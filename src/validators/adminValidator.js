import { body, param } from "express-validator";
import { COUPON_TYPES } from "../constants/index.js";

export const blockUserValidator = [
  param("id").isMongoId().withMessage("Invalid user id"),
  body("blocked").isBoolean().withMessage("blocked must be true or false").toBoolean(),
  body("reason").optional().isString().trim().isLength({ max: 200 }),
];

export const adjustStockValidator = [
  param("productId").isMongoId().withMessage("Invalid product id"),
  body("change").isInt().withMessage("change must be a whole number (negative to reduce)").toInt(),
  body("reason").optional().isIn(["restock", "adjustment", "damage"]).withMessage("reason must be restock, adjustment or damage"),
  body("note").optional().isString().trim().isLength({ max: 200 }),
];

export const broadcastValidator = [
  body("title").isString().trim().notEmpty().isLength({ max: 120 }).withMessage("Title is required (max 120)"),
  body("body").isString().trim().notEmpty().isLength({ max: 500 }).withMessage("Body is required (max 500)"),
  body("image").optional({ values: "falsy" }).isURL().withMessage("Image must be a URL"),
  body("link").optional({ values: "falsy" }).isString().trim(),
  body("audience").optional().isIn(["customers", "all"]),
];

const couponRules = ({ isUpdate }) => {
  const opt = (c) => (isUpdate ? c.optional() : c);
  return [
    opt(body("code"))
      .isString()
      .trim()
      .matches(/^[A-Za-z0-9_-]{3,20}$/)
      .withMessage("Code must be 3–20 letters/numbers"),
    body("description").optional().isString().trim().isLength({ max: 200 }),
    opt(body("type")).isIn(Object.values(COUPON_TYPES)).withMessage("type must be percentage or fixed"),
    opt(body("value")).isFloat({ gt: 0 }).withMessage("value must be greater than 0").toFloat(),
    body("maxDiscount").optional({ values: "null" }).isFloat({ min: 0 }).toFloat(),
    body("minOrderAmount").optional().isFloat({ min: 0 }).toFloat(),
    body("startsAt").optional().isISO8601().toDate(),
    opt(body("expiresAt")).isISO8601().withMessage("expiresAt must be a date").toDate(),
    body("usageLimit").optional({ values: "null" }).isInt({ min: 1 }).toInt(),
    body("perUserLimit").optional().isInt({ min: 1 }).toInt(),
    body("isActive").optional().isBoolean().toBoolean(),
  ];
};

export const createCouponValidator = couponRules({ isUpdate: false });
export const updateCouponValidator = [param("id").isMongoId(), ...couponRules({ isUpdate: true })];

export const reviewVisibilityValidator = [
  param("id").isMongoId().withMessage("Invalid review id"),
  body("isVisible").isBoolean().toBoolean(),
];
