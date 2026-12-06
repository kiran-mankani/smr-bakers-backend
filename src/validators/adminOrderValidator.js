import { body, param } from "express-validator";
import { ORDER_STATUS, PAYMENT_STATUS } from "../constants/index.js";

export const updateStatusValidator = [
  param("id").isMongoId().withMessage("Invalid order id"),
  body("status")
    .isIn(Object.values(ORDER_STATUS))
    .withMessage(`Status must be one of: ${Object.values(ORDER_STATUS).join(", ")}`),
  body("note").optional().isString().trim().isLength({ max: 300 }),
  body("cancelReason")
    .if(body("status").equals(ORDER_STATUS.CANCELLED))
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Please give a cancellation reason (it is shown to the customer)")
    .isLength({ max: 200 }),
];

export const updatePaymentValidator = [
  param("id").isMongoId().withMessage("Invalid order id"),
  body("status")
    .isIn([PAYMENT_STATUS.PAID, PAYMENT_STATUS.REFUND_PENDING, PAYMENT_STATUS.REFUNDED])
    .withMessage("Status must be paid, refund_pending or refunded"),
  body("transactionId").optional().isString().trim().isLength({ max: 100 }),
  body("note").optional().isString().trim().isLength({ max: 300 }),
];

export const adminNoteValidator = [
  param("id").isMongoId().withMessage("Invalid order id"),
  body("adminNote").isString().trim().isLength({ max: 1000 }),
];
