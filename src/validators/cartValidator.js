import { body, param } from "express-validator";

export const addToCartValidator = [
  body("productId").isMongoId().withMessage("Invalid productId"),
  body("quantity").optional().isInt({ min: 1, max: 100 }).withMessage("Quantity must be a whole number 1–100").toInt(),
];

export const updateCartItemValidator = [
  param("productId").isMongoId().withMessage("Invalid productId"),
  body("quantity").isInt({ min: 1, max: 100 }).withMessage("Quantity must be a whole number 1–100").toInt(),
];

export const productIdParamValidator = [param("productId").isMongoId().withMessage("Invalid productId")];

export const mergeCartValidator = [
  body("items").isArray({ max: 100 }).withMessage("items must be an array"),
  body("items.*.productId").isMongoId(),
  body("items.*.quantity").optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const applyCouponValidator = [
  body("code").isString().trim().isLength({ min: 3, max: 20 }).withMessage("Enter a valid coupon code"),
];
