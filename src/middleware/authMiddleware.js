import jwt from "jsonwebtoken";
import User from "../models/User.js";
import ApiError from "../utils/ApiError.js";
import asyncHandler from "../utils/asyncHandler.js";
import env from "../config/env.js";

const extractToken = (req) => {
  const header = req.headers.authorization;
  return header && header.startsWith("Bearer ") ? header.slice(7).trim() : null;
};

/* Resolves the user behind a token, or throws an ApiError */
const resolveUser = async (token) => {
  let decoded;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET);
  } catch (err) {
    throw new ApiError(
      401,
      err.name === "TokenExpiredError" ? "Access token expired" : "Invalid token"
    );
  }

  const user = await User.findById(decoded.id).select("+passwordChangedAt");
  if (!user) throw new ApiError(401, "User no longer exists");
  if (user.deletedAt) throw new ApiError(401, "This account has been deleted.");
  if (!user.isActive) throw new ApiError(403, "Your account has been blocked. Please contact support.");
  if (user.changedPasswordAfter(decoded.iat)) {
    throw new ApiError(401, "Password was changed recently. Please login again.");
  }
  return user;
};

/**
 * protect — verifies JWT and attaches req.user
 */
export const protect = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) throw new ApiError(401, "Not authorized, no token provided");
  req.user = await resolveUser(token);
  next();
});

/**
 * optionalAuth — attaches req.user when a valid token is sent, otherwise
 * continues as a guest. Used on public catalogue routes so admins can
 * see inactive products while customers can't.
 */
export const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = await resolveUser(token);
    } catch (err) {
      // A blocked account must hear about it (the app then signs it out);
      // any other token problem just means "browse as a guest".
      if (err?.statusCode === 403) throw err;
      req.user = undefined;
    }
  }
  next();
});

/**
 * authorize — RBAC check
 * Usage: authorize("admin") or authorize("admin", "customer")
 */
export const authorize = (...roles) => (req, res, next) => {
  if (!req.user) return next(new ApiError(401, "Not authenticated"));
  if (!roles.includes(req.user.role)) {
    return next(new ApiError(403, "You are not allowed to access this resource"));
  }
  next();
};
