import { body, param } from "express-validator";
import { PAYMENT_METHODS } from "../constants/index.js";
import { addressRules } from "./userValidator.js";

/* Either a saved addressId, or an inline shippingAddress, or neither
   (the default saved address is used). */
export const createOrderValidator = [
  body("paymentMethod")
    .isIn(Object.values(PAYMENT_METHODS))
    .withMessage(`paymentMethod must be one of: ${Object.values(PAYMENT_METHODS).join(", ")}`),
  body("addressId").optional().isMongoId().withMessage("Invalid addressId"),
  body("shippingAddress").optional().isObject(),
  ...addressRules("shippingAddress.", { when: body("shippingAddress").exists() }),
  body("customerNote").optional().isString().trim().isLength({ max: 300 }).withMessage("Note cannot exceed 300 characters"),
];

export const orderIdValidator = [param("id").isMongoId().withMessage("Invalid order id")];

export const cancelOrderValidator = [
  ...orderIdValidator,
  body("reason").optional().isString().trim().isLength({ max: 200 }),
];
