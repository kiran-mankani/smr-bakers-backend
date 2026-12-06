import jwt from "jsonwebtoken";
import crypto from "crypto";
import RefreshToken from "../models/RefreshToken.js";
import env from "../config/env.js";
import ApiError from "./ApiError.js";
import { sha256 } from "./helpers.js";

/**
 * Sign a short-lived access token.
 */
export const signAccessToken = (user) =>
  jwt.sign({ id: user._id, role: user.role }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });

/**
 * Sign a long-lived refresh token and persist its HASH in DB
 * (a leaked DB dump can't be replayed as valid refresh tokens).
 */
export const signRefreshToken = async (user, meta = {}) => {
  const jti = crypto.randomBytes(32).toString("hex");

  const token = jwt.sign({ id: user._id, jti }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  });

  const decoded = jwt.decode(token);

  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(token),
    expiresAt: new Date(decoded.exp * 1000),
    userAgent: meta.userAgent || "",
    ip: meta.ip || "",
  });

  return token;
};

export const issueTokenPair = async (user, meta = {}) => ({
  accessToken: signAccessToken(user),
  refreshToken: await signRefreshToken(user, meta),
});

/**
 * Verify a refresh token and return its payload. Throws if invalid.
 */
export const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch {
    throw new ApiError(401, "Invalid or expired refresh token");
  }
};

/**
 * Rotate: revoke old, issue new. Returns { accessToken, refreshToken }.
 * Re-use of an already-rotated token means it was stolen — revoke the
 * whole family (all sessions of that user).
 */
export const rotateRefreshToken = async (oldToken, user, meta = {}) => {
  const stored = await RefreshToken.findOne({ tokenHash: sha256(oldToken) });

  if (!stored) throw new ApiError(401, "Refresh token not recognized");
  if (stored.revoked) {
    await revokeAllUserTokens(stored.user);
    throw new ApiError(401, "Refresh token reuse detected. Please login again.");
  }

  const newRefresh = await signRefreshToken(user, meta);

  stored.revoked = true;
  stored.replacedByHash = sha256(newRefresh);
  await stored.save();

  return { accessToken: signAccessToken(user), refreshToken: newRefresh };
};

/**
 * Revoke a single refresh token (logout).
 */
export const revokeRefreshToken = async (token) => {
  await RefreshToken.updateOne({ tokenHash: sha256(token) }, { $set: { revoked: true } });
};

/**
 * Revoke all refresh tokens for a user (logout everywhere / password change).
 */
export const revokeAllUserTokens = async (userId) => {
  await RefreshToken.updateMany({ user: userId, revoked: false }, { $set: { revoked: true } });
};
