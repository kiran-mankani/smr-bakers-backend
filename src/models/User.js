import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { USER_ROLES } from "../constants/index.js";

export const MAX_ADDRESSES = 5;
export const MAX_DEVICE_TOKENS = 10;

/* Saved delivery address (customers usually have Home / Office) */
const addressSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, default: "Home", maxlength: 30 },
    fullName: { type: String, required: true, trim: true, maxlength: 60 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    addressLine: { type: String, required: true, trim: true, maxlength: 200 },
    area: { type: String, trim: true, default: "", maxlength: 80 },
    city: { type: String, required: true, trim: true, maxlength: 50 },
    province: { type: String, trim: true, default: "", maxlength: 50 },
    postalCode: { type: String, trim: true, default: "", maxlength: 10 },
    landmark: { type: String, trim: true, default: "", maxlength: 100 },
    location: {
      lat: { type: Number, min: -90, max: 90 },
      lng: { type: Number, min: -180, max: 180 },
    },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

/* Firebase Cloud Messaging registration token (one per device/browser) */
const deviceTokenSchema = new mongoose.Schema(
  {
    token: { type: String, required: true },
    platform: { type: String, enum: ["web", "android", "ios"], default: "web" },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters"],
      maxlength: [50, "Name cannot exceed 50 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Invalid email format"],
    },
    phone: {
      type: String,
      trim: true,
      default: "",
      maxlength: 20,
    },
    /* Customers sign in with an email code or Google, so only staff
       (admin) accounts without Google need a password */
    password: {
      type: String,
      required: [
        function () {
          return this.role !== "customer" && !this.googleId;
        },
        "Password is required",
      ],
      minlength: [6, "Password must be at least 6 characters"],
      select: false,
    },
    /* Google account id ("sub" claim). Set when the user signs in with Google */
    googleId: { type: String, unique: true, sparse: true },

    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.CUSTOMER,
      index: true,
    },
    isVerified: { type: Boolean, default: false },

    /* Admin can block abusive accounts (fake COD orders etc.) */
    isActive: { type: Boolean, default: true, index: true },
    blockedReason: { type: String, default: "" },

    /* Set when the customer deletes their account. The record is kept
       (anonymised) so past orders and payments stay consistent. */
    deletedAt: { type: Date, default: null, index: true },

    /* OTPs — hashed, with brute-force protection */
    otp: { type: String, select: false },
    otpExpiry: { type: Date, select: false },
    otpAttempts: { type: Number, default: 0, select: false },
    resetOtp: { type: String, select: false },
    resetOtpExpiry: { type: Date, select: false },
    resetOtpAttempts: { type: Number, default: 0, select: false },

    /* Access tokens issued before this moment are rejected */
    passwordChangedAt: { type: Date, select: false },
    lastLoginAt: { type: Date },

    profile: {
      profileImage: { type: String, default: "" },
      gender: { type: String, enum: ["male", "female", "other", ""], default: "" },
      dateOfBirth: { type: Date },
      bio: {
        type: String,
        default: "",
        maxlength: [500, "Bio cannot exceed 500 characters"],
      },
      language: { type: String, enum: ["en", "ur"], default: "en" },
    },

    addresses: {
      type: [addressSchema],
      default: [],
      validate: {
        validator: (arr) => arr.length <= MAX_ADDRESSES,
        message: `You can save up to ${MAX_ADDRESSES} addresses`,
      },
    },

    deviceTokens: {
      type: [deviceTokenSchema],
      default: [],
      select: false,
    },

    notificationPreferences: {
      orderUpdates: { type: Boolean, default: true },
      promotions: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

userSchema.index({ createdAt: -1 });

userSchema.pre("save", async function () {
  if (!this.isModified("password") || !this.password) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  // -1s so a token issued in the same second as the change is still valid
  if (!this.isNew) this.passwordChangedAt = new Date(Date.now() - 1000);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password) return false; // Google-only account, no password set yet
  return bcrypt.compare(candidatePassword, this.password);
};

/* Was the JWT (iat in seconds) issued before the last password change? */
userSchema.methods.changedPasswordAfter = function (jwtIat) {
  if (!this.passwordChangedAt) return false;
  return Math.floor(this.passwordChangedAt.getTime() / 1000) > jwtIat;
};

userSchema.methods.toSafeObject = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.googleId;
  delete obj.otp;
  delete obj.otpExpiry;
  delete obj.otpAttempts;
  delete obj.resetOtp;
  delete obj.resetOtpExpiry;
  delete obj.resetOtpAttempts;
  delete obj.passwordChangedAt;
  delete obj.deviceTokens;
  delete obj.__v;
  return obj;
};

const User = mongoose.model("User", userSchema);
export default User;
