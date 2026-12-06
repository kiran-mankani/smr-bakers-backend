import rateLimit, { ipKeyGenerator } from "express-rate-limit";

const handler = (req, res, next, options) =>
  res.status(options.statusCode).json({
    success: false,
    statusCode: options.statusCode,
    message: options.message,
    errors: [],
  });

/* General API limit per IP */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: "Too many requests, please try again later.",
  handler,
});

/* Login / signup / OTP — stops brute force & email/SMS bombing */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: "Too many attempts, please try again in 15 minutes.",
  handler,
});

/* Order placement — stops fake COD order spam */
export const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? String(req.user._id) : ipKeyGenerator(req.ip)),
  message: "Too many orders placed. Please try again later.",
  handler,
});
