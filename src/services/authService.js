import { OAuth2Client } from "google-auth-library";
import User from "../models/User.js";
import EmailLoginCode from "../models/EmailLoginCode.js";
import ApiError from "../utils/ApiError.js";
import env from "../config/env.js";
import { generateOtp, hashOtp, getOtpExpiry, OTP_MAX_ATTEMPTS } from "../utils/generateOtp.js";
import { sendVerificationOtpEmail, sendResetPasswordOtpEmail, sendLoginCodeEmail } from "../utils/sendEmail.js";
import { USER_ROLES } from "../constants/index.js";
import {
  issueTokenPair,
  verifyRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
} from "../utils/tokenUtils.js";
import { safeEqual } from "../utils/helpers.js";
import { removeDeviceToken } from "./notificationService.js";

const RESEND_COOLDOWN_MS = 60 * 1000;

/* Send the email; in development fall back to logging the OTP */
const deliverOtp = async (sender, email, otp, label) => {
  try {
    await sender(email, otp);
  } catch (mailErr) {
    console.error(`⚠️  ${label} email failed:`, mailErr.message);
    if (!env.isProd) console.log(`📧 [DEV FALLBACK] ${label} OTP for ${email}: ${otp}`);
  }
};

/* Shared OTP check with attempt counting (prevents brute-forcing 6 digits) */
const checkOtp = async (user, otp, { hashField, expiryField, attemptsField }) => {
  if (!user[hashField] || !user[expiryField]) {
    throw new ApiError(400, "No OTP found. Please request a new one.");
  }
  if (user[expiryField] < new Date()) {
    throw new ApiError(400, "OTP has expired. Please request a new one.");
  }
  if ((user[attemptsField] || 0) >= OTP_MAX_ATTEMPTS) {
    throw new ApiError(429, "Too many wrong attempts. Please request a new OTP.");
  }
  if (!safeEqual(user[hashField], hashOtp(otp))) {
    user[attemptsField] = (user[attemptsField] || 0) + 1;
    await user.save({ validateBeforeSave: false });
    throw new ApiError(400, "Invalid OTP");
  }
};

const sessionMeta = (req) => ({
  userAgent: req?.headers?.["user-agent"] || "",
  ip: req?.ip || "",
});

const buildSession = async (user, req) => {
  const { accessToken, refreshToken } = await issueTokenPair(user, sessionMeta(req));
  return {
    user: user.toSafeObject(),
    accessToken,
    refreshToken,
    token: accessToken, // backward-compat alias for older frontends
  };
};

/* ============================ Signup ============================ */
export const signupUser = async ({ name, email, password, phone = "" }) => {
  const existing = await User.findOne({ email }).select("+otpExpiry");
  if (existing) {
    if (existing.isVerified) throw new ApiError(409, "Email is already registered");

    // Unverified account re-signing up: refresh details & send a new OTP
    const otp = generateOtp();
    existing.name = name;
    existing.password = password;
    existing.phone = phone;
    existing.otp = hashOtp(otp);
    existing.otpExpiry = getOtpExpiry();
    existing.otpAttempts = 0;
    await existing.save();
    await deliverOtp(sendVerificationOtpEmail, email, otp, "Verification");
    return { user: existing.toSafeObject(), message: "Verification code sent to your email" };
  }

  const otp = generateOtp();
  const user = await User.create({
    name,
    email,
    password,
    phone,
    role: USER_ROLES.CUSTOMER,
    isVerified: false,
    otp: hashOtp(otp),
    otpExpiry: getOtpExpiry(),
  });

  await deliverOtp(sendVerificationOtpEmail, email, otp, "Verification");
  return { user: user.toSafeObject(), message: "Verification code sent to your email" };
};

/* ============================ Verify email ============================ */
export const verifyOtpService = async ({ email, otp }, req) => {
  const user = await User.findOne({ email }).select("+otp +otpExpiry +otpAttempts");
  if (!user) throw new ApiError(400, "Invalid OTP");
  if (user.isVerified) throw new ApiError(400, "Email is already verified");

  await checkOtp(user, otp, { hashField: "otp", expiryField: "otpExpiry", attemptsField: "otpAttempts" });

  user.isVerified = true;
  user.otp = undefined;
  user.otpExpiry = undefined;
  user.otpAttempts = 0;
  user.lastLoginAt = new Date();
  await user.save();

  // Log the user straight in after verifying
  return buildSession(user, req);
};

/* ============================ Login ============================ */
export const loginUser = async ({ email, password }, req) => {
  const user = await User.findOne({ email }).select("+password");
  // Same message for both cases so attackers can't probe which emails exist
  if (user && !user.password && user.googleId) {
    throw new ApiError(400, "This account uses Google sign-in. Tap \"Continue with Google\", or use \"Forgot password\" to set a password.");
  }
  if (user && !user.password && user.role === USER_ROLES.CUSTOMER) {
    throw new ApiError(400, "This account signs in with an email code. Go back to Sign in and tap \"Send me a code\".");
  }
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, "Invalid email or password");
  }
  if (!user.isActive) throw new ApiError(403, "Your account has been blocked. Please contact support.");
  if (!user.isVerified) throw new ApiError(403, "Please verify your email before logging in");

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  return buildSession(user, req);
};

/* ============================ Password-less email code (customers) ============================ */

const nameFromEmail = (email) => {
  const base = email.split("@")[0].replace(/[._\-+\d]+/g, " ").trim();
  const name = base ? base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 50) : "";
  return name.length >= 2 ? name : "Customer";
};

/* Step 1: email a 6-digit code. Works for new and returning customers;
   the account is only created once the code is verified. */
export const sendLoginCodeService = async ({ email }) => {
  const generic = { message: "We've sent a 6-digit code to your email" };

  const user = await User.findOne({ email });
  if (user && user.role !== USER_ROLES.CUSTOMER) {
    throw new ApiError(403, "Staff accounts sign in with a password. Use \"Staff sign-in\".");
  }
  if (user && !user.isActive) throw new ApiError(403, "Your account has been blocked. Please contact support.");

  const existing = await EmailLoginCode.findOne({ email });
  if (existing && Date.now() - existing.lastSentAt.getTime() < RESEND_COOLDOWN_MS) {
    throw new ApiError(429, "Please wait a minute before requesting another code");
  }

  const otp = generateOtp();
  await EmailLoginCode.findOneAndUpdate(
    { email },
    { email, codeHash: hashOtp(otp), expiresAt: getOtpExpiry(), attempts: 0, lastSentAt: new Date() },
    { upsert: true, setDefaultsOnInsert: true }
  );

  await deliverOtp(sendLoginCodeEmail, email, otp, "Sign-in");
  return generic;
};

/* Step 2: check the code, then sign in (creating the account on first use).
   A brand-new customer without a name gets { needsName: true } and the code
   stays valid, so the app can ask for their name and send it again. */
/* +923001234567 / 00923001234567 / 3001234567 / 0300-1234567 → 03001234567 */
const toLocalPhone = (phone = "") =>
  String(phone)
    .replace(/[\s-]/g, "")
    .replace(/^(\+92|0092)/, "0")
    .replace(/^3/, "03");

export const verifyLoginCodeService = async ({ email, otp, name, phone }, req) => {
  const record = await EmailLoginCode.findOne({ email });
  if (!record) throw new ApiError(400, "No code found. Please request a new one.");
  if (record.expiresAt < new Date()) throw new ApiError(400, "This code has expired. Please request a new one.");
  if (record.attempts >= OTP_MAX_ATTEMPTS) throw new ApiError(429, "Too many wrong attempts. Please request a new code.");
  if (!safeEqual(record.codeHash, hashOtp(otp))) {
    record.attempts += 1;
    await record.save();
    throw new ApiError(400, "That code is not correct");
  }

  let user = await User.findOne({ email }).select("+password +otp +otpExpiry +otpAttempts");
  const isNewUser = !user;

  if (isNewUser && !name) return { needsName: true };
  // New customers give their mobile number with their name (shown to staff for delivery)
  if (isNewUser && !phone) throw new ApiError(400, "Please enter your mobile number");

  if (user) {
    if (user.role !== USER_ROLES.CUSTOMER) throw new ApiError(403, "Staff accounts sign in with a password.");
    if (!user.isActive) throw new ApiError(403, "Your account has been blocked. Please contact support.");
    if (!user.isVerified) {
      user.password = undefined;
      user.isVerified = true;
      user.otp = undefined;
      user.otpExpiry = undefined;
      user.otpAttempts = 0;
    }
  } else {
    user = new User({
      name: (name || "").trim() || nameFromEmail(email),
      email,
      phone: toLocalPhone(phone),
      role: USER_ROLES.CUSTOMER,
      isVerified: true,
    });
  }

  user.lastLoginAt = new Date();
  await user.save();
  await EmailLoginCode.deleteOne({ _id: record._id });

  return { ...(await buildSession(user, req)), isNewUser };
};

/* ============================ Continue with Google ============================ */
const googleClient = new OAuth2Client();

const verifyGoogleIdToken = async (idToken) => {
  if (!env.GOOGLE_CLIENT_IDS.length) throw new ApiError(503, "Google sign-in is not configured");
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_IDS });
    return ticket.getPayload();
  } catch {
    throw new ApiError(401, "Google sign-in failed. Please try again.");
  }
};

const nameFromGoogle = (payload) => {
  const name = (payload.name || payload.given_name || payload.email.split("@")[0]).trim().slice(0, 50);
  return name.length >= 2 ? name : "Customer";
};

/* One endpoint for both sign-up and sign-in: finds the account by Google id,
   then by email (linking it), otherwise creates a new verified customer. */
export const googleAuthService = async ({ idToken }, req) => {
  const payload = await verifyGoogleIdToken(idToken);
  if (!payload?.email || !payload.email_verified) {
    throw new ApiError(400, "Your Google account email is not verified");
  }
  const email = payload.email.toLowerCase();

  let user = await User.findOne({ googleId: payload.sub });
  if (!user) {
    user = await User.findOne({ email }).select("+password +otp +otpExpiry +otpAttempts");
    if (user) {
      // Link Google to the existing email account
      user.googleId = payload.sub;
      if (!user.isVerified) {
        // Nobody proved ownership of this inbox before — Google just did.
        // Drop the unverified password so whoever signed up with it can't log in.
        user.password = undefined;
        user.isVerified = true;
        user.otp = undefined;
        user.otpExpiry = undefined;
        user.otpAttempts = 0;
      }
      if (!user.profile?.profileImage && payload.picture) user.profile.profileImage = payload.picture;
    } else {
      user = new User({
        name: nameFromGoogle(payload),
        email,
        googleId: payload.sub,
        role: USER_ROLES.CUSTOMER,
        isVerified: true,
        profile: { profileImage: payload.picture || "" },
      });
    }
  }

  if (!user.isActive) throw new ApiError(403, "Your account has been blocked. Please contact support.");

  user.lastLoginAt = new Date();
  await user.save();

  return buildSession(user, req);
};

/* ============================ Resend OTP ============================ */
export const resendOtpService = async ({ email }) => {
  const generic = { message: "If the account exists and is unverified, a new code has been sent" };
  const user = await User.findOne({ email }).select("+otpExpiry");
  if (!user || user.isVerified) return generic;

  // otpExpiry - TTL = when the last OTP was issued
  const issuedAt = user.otpExpiry ? user.otpExpiry.getTime() - 10 * 60 * 1000 : 0;
  if (Date.now() - issuedAt < RESEND_COOLDOWN_MS) {
    throw new ApiError(429, "Please wait a minute before requesting another code");
  }

  const otp = generateOtp();
  user.otp = hashOtp(otp);
  user.otpExpiry = getOtpExpiry();
  user.otpAttempts = 0;
  await user.save({ validateBeforeSave: false });

  await deliverOtp(sendVerificationOtpEmail, email, otp, "Verification");
  return generic;
};

/* ============================ Forgot / reset password ============================ */
export const forgotPasswordService = async ({ email }) => {
  // Always the same response — never reveal whether an email is registered
  const generic = { message: "If an account exists for this email, a reset code has been sent" };
  const user = await User.findOne({ email }).select("+resetOtpExpiry");
  if (!user || !user.isActive) return generic;

  const issuedAt = user.resetOtpExpiry ? user.resetOtpExpiry.getTime() - 10 * 60 * 1000 : 0;
  if (Date.now() - issuedAt < RESEND_COOLDOWN_MS) return generic;

  const otp = generateOtp();
  user.resetOtp = hashOtp(otp);
  user.resetOtpExpiry = getOtpExpiry();
  user.resetOtpAttempts = 0;
  await user.save({ validateBeforeSave: false });

  await deliverOtp(sendResetPasswordOtpEmail, email, otp, "Reset");
  return generic;
};

export const resetPasswordService = async ({ email, otp, newPassword }) => {
  const user = await User.findOne({ email }).select("+resetOtp +resetOtpExpiry +resetOtpAttempts");
  if (!user) throw new ApiError(400, "Invalid OTP");

  await checkOtp(user, otp, {
    hashField: "resetOtp",
    expiryField: "resetOtpExpiry",
    attemptsField: "resetOtpAttempts",
  });

  user.password = newPassword; // pre-save hook re-hashes + sets passwordChangedAt
  user.resetOtp = undefined;
  user.resetOtpExpiry = undefined;
  user.resetOtpAttempts = 0;
  // Resetting via email OTP proves ownership of the inbox
  if (!user.isVerified) user.isVerified = true;
  await user.save();

  await revokeAllUserTokens(user._id);
  return { message: "Password reset successful. Please login." };
};

/* ============================ Sessions ============================ */
export const refreshTokens = async ({ refreshToken }, req) => {
  if (!refreshToken) throw new ApiError(400, "Refresh token required");
  const payload = verifyRefreshToken(refreshToken);

  const user = await User.findById(payload.id);
  if (!user) throw new ApiError(401, "User no longer exists");
  if (!user.isActive) throw new ApiError(403, "Your account has been blocked");

  const tokens = await rotateRefreshToken(refreshToken, user, sessionMeta(req));
  return { ...tokens, token: tokens.accessToken };
};

/* Logout this device: revoke its refresh token + stop its push notifications */
export const logoutUser = async ({ refreshToken, deviceToken } = {}, userId) => {
  if (refreshToken) await revokeRefreshToken(refreshToken);
  if (deviceToken && userId) await removeDeviceToken(userId, deviceToken);
  return { message: "Logged out successfully" };
};

export const logoutAll = async (userId) => {
  await revokeAllUserTokens(userId);
  await User.updateOne({ _id: userId }, { $set: { deviceTokens: [] } });
  return { message: "Logged out from all devices" };
};
