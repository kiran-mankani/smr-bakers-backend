import mongoose from "mongoose";
import ApiError from "../utils/ApiError.js";
import env from "../config/env.js";

/* Translate known library errors into clean 4xx responses instead of 500s */
const normalizeError = (err) => {
  if (err instanceof ApiError) return err;

  // Bad ObjectId in params/body → 400, not 500
  if (err instanceof mongoose.Error.CastError) {
    return new ApiError(400, `Invalid ${err.path}: ${err.value}`);
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new ApiError(400, "Validation failed", errors);
  }

  // Duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || "field";
    return new ApiError(409, `${field} already exists`);
  }

  // Malformed JSON body
  if (err.type === "entity.parse.failed") {
    return new ApiError(400, "Malformed JSON in request body");
  }
  if (err.type === "entity.too.large") {
    return new ApiError(413, "Request body too large");
  }

  if (err.statusCode && err.statusCode < 500) {
    return new ApiError(err.statusCode, err.message);
  }

  const wrapped = new ApiError(500, env.isProd ? "Internal Server Error" : err.message);
  wrapped.stack = err.stack;
  return wrapped;
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const error = normalizeError(err);

  if (error.statusCode >= 500) {
    console.error(`❌ ${req.method} ${req.originalUrl} →`, err);
  } else if (!env.isProd) {
    console.warn(`⚠️  ${req.method} ${req.originalUrl} → ${error.statusCode} ${error.message}`);
  }

  res.status(error.statusCode).json({
    success: false,
    statusCode: error.statusCode,
    message: error.message,
    errors: error.errors || [],
    ...(!env.isProd && { stack: error.stack }),
  });
};

export default errorHandler;
