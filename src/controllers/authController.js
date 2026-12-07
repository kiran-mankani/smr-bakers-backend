import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import {
  signupUser,
  verifyOtpService,
  loginUser,
  googleAuthService,
  sendLoginCodeService,
  verifyLoginCodeService,
  resendOtpService,
  forgotPasswordService,
  resetPasswordService,
  refreshTokens,
  logoutUser,
  logoutAll as logoutAllService,
} from "../services/authService.js";

export const signup = asyncHandler(async (req, res) => {
  const { name, email, password, phone } = req.body;
  const data = await signupUser({ name, email, password, phone });
  res.status(201).json(new ApiResponse(201, data, "Signup successful. Please verify your email."));
});

export const verifyOtp = asyncHandler(async (req, res) => {
  const data = await verifyOtpService({ email: req.body.email, otp: req.body.otp }, req);
  res.status(200).json(new ApiResponse(200, data, "Email verified successfully"));
});

export const login = asyncHandler(async (req, res) => {
  const data = await loginUser({ email: req.body.email, password: req.body.password }, req);
  res.status(200).json(new ApiResponse(200, data, "Login successful"));
});

export const googleAuth = asyncHandler(async (req, res) => {
  const data = await googleAuthService({ idToken: req.body.idToken }, req);
  res.status(200).json(new ApiResponse(200, data, "Signed in with Google"));
});

export const sendLoginCode = asyncHandler(async (req, res) => {
  const data = await sendLoginCodeService({ email: req.body.email });
  res.status(200).json(new ApiResponse(200, data, data.message));
});

export const verifyLoginCode = asyncHandler(async (req, res) => {
  const { email, otp, name, phone } = req.body;
  const data = await verifyLoginCodeService({ email, otp, name, phone }, req);
  res.status(200).json(new ApiResponse(200, data, data.needsName ? "Tell us your name to finish" : "Signed in"));
});

export const resendOtp = asyncHandler(async (req, res) => {
  const data = await resendOtpService({ email: req.body.email });
  res.status(200).json(new ApiResponse(200, data, data.message));
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const data = await forgotPasswordService({ email: req.body.email });
  res.status(200).json(new ApiResponse(200, data, data.message));
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body;
  const data = await resetPasswordService({ email, otp, newPassword });
  res.status(200).json(new ApiResponse(200, data, data.message));
});

export const refresh = asyncHandler(async (req, res) => {
  const data = await refreshTokens({ refreshToken: req.body.refreshToken }, req);
  res.status(200).json(new ApiResponse(200, data, "Token refreshed"));
});

export const logout = asyncHandler(async (req, res) => {
  const data = await logoutUser(req.body, req.user?._id);
  res.status(200).json(new ApiResponse(200, data, "Logged out"));
});

export const logoutAll = asyncHandler(async (req, res) => {
  const data = await logoutAllService(req.user._id);
  res.status(200).json(new ApiResponse(200, data, "Logged out from all devices"));
});
