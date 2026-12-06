import { Router } from "express";
import * as auth from "../controllers/authController.js";
import {
  signupValidator,
  loginValidator,
  googleAuthValidator,
  verifyOtpValidator,
  emailOnlyValidator,
  verifyLoginCodeValidator,
  resetPasswordValidator,
  refreshValidator,
  logoutValidator,
} from "../validators/authValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect, optionalAuth } from "../middleware/authMiddleware.js";
import { authLimiter } from "../middleware/rateLimitMiddleware.js";

const router = Router();

router.post("/signup", authLimiter, signupValidator, validate, auth.signup);
router.post("/verify-otp", authLimiter, verifyOtpValidator, validate, auth.verifyOtp);
router.post("/login", authLimiter, loginValidator, validate, auth.login);
router.post("/google", authLimiter, googleAuthValidator, validate, auth.googleAuth);
router.post("/email/send-code", authLimiter, emailOnlyValidator, validate, auth.sendLoginCode);
router.post("/email/verify-code", authLimiter, verifyLoginCodeValidator, validate, auth.verifyLoginCode);
router.post("/resend-otp", authLimiter, emailOnlyValidator, validate, auth.resendOtp);
router.post("/forgot-password", authLimiter, emailOnlyValidator, validate, auth.forgotPassword);
router.post("/reset-password", authLimiter, resetPasswordValidator, validate, auth.resetPassword);

router.post("/refresh", refreshValidator, validate, auth.refresh);
router.post("/logout", optionalAuth, logoutValidator, validate, auth.logout);
router.post("/logout-all", protect, auth.logoutAll);

export default router;
