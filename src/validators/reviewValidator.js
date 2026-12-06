import { body, param } from "express-validator";

export const createReviewValidator = [
  param("id").isMongoId().withMessage("Invalid product id"),
  body("rating").isInt({ min: 1, max: 5 }).withMessage("Rating must be 1–5").toInt(),
  body("comment").optional().isString().trim().isLength({ max: 1000 }).withMessage("Comment cannot exceed 1000 characters"),
];

export const updateReviewValidator = [
  param("reviewId").isMongoId().withMessage("Invalid review id"),
  body("rating").optional().isInt({ min: 1, max: 5 }).withMessage("Rating must be 1–5").toInt(),
  body("comment").optional().isString().trim().isLength({ max: 1000 }),
];

export const reviewIdValidator = [param("reviewId").isMongoId().withMessage("Invalid review id")];
