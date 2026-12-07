import { body } from "express-validator";

export const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>_+\-=[\]\\;'`~]).{8,}$/;

export const STRONG_PASSWORD_MESSAGE =
  "Password must be at least 8 characters and include uppercase, lowercase, number, and special character";

/* Pakistani mobile: 03XXXXXXXXX or +923XXXXXXXXX */
export const PK_PHONE_REGEX = /^(\+92|0092|0)?3\d{9}$/;

const email = () =>
  body("email")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Invalid email format")
    .normalizeEmail({ gmail_remove_dots: false });

const otp = () =>
  body("otp").isString().trim().matches(/^\d{6}$/).withMessage("OTP must be 6 digits");

export const signupValidator = [
  body("name")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Name is required")
    .isLength({ min: 2, max: 50 })
    .withMessage("Name must be between 2 and 50 characters"),
  body("phone")
    .optional({ values: "falsy" })
    .isString()
    .customSanitizer((v) => String(v).replace(/[\s-]/g, ""))
    .matches(PK_PHONE_REGEX)
    .withMessage("Enter a valid Pakistani mobile number (03XXXXXXXXX)"),
  email(),
  body("password").isString().matches(STRONG_PASSWORD_REGEX).withMessage(STRONG_PASSWORD_MESSAGE),
  body("phone")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .matches(PK_PHONE_REGEX)
    .withMessage("Enter a valid Pakistani mobile number (03XXXXXXXXX)"),
];

export const loginValidator = [
  email(),
  body("password").isString().notEmpty().withMessage("Password is required"),
];

export const googleAuthValidator = [
  body("idToken").isString().trim().notEmpty().withMessage("Google ID token is required"),
];

export const verifyOtpValidator = [email(), otp()];

export const emailOnlyValidator = [email()];

export const verifyLoginCodeValidator = [
  email(),
  otp(),
  body("name")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("Name must be between 2 and 50 characters"),
];

export const resetPasswordValidator = [
  email(),
  otp(),
  body("newPassword").isString().matches(STRONG_PASSWORD_REGEX).withMessage(STRONG_PASSWORD_MESSAGE),
];

export const refreshValidator = [
  body("refreshToken").isString().notEmpty().withMessage("Refresh token is required"),
];

export const logoutValidator = [
  body("refreshToken").optional().isString(),
  body("deviceToken").optional().isString(),
];
