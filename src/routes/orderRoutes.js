import { Router } from "express";
import * as order from "../controllers/orderController.js";
import { createOrderValidator, orderIdValidator, cancelOrderValidator } from "../validators/orderValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";
import { orderLimiter } from "../middleware/rateLimitMiddleware.js";

const router = Router();

router.use(protect);

router.get("/checkout-summary", order.checkoutSummary);
router.post("/", orderLimiter, createOrderValidator, validate, order.create);
router.get("/", order.getMyOrders);
router.get("/:id", orderIdValidator, validate, order.getMyOrder);
router.get("/:id/receipt", orderIdValidator, validate, order.receipt);
router.patch("/:id/cancel", cancelOrderValidator, validate, order.cancel);
router.post("/:id/reorder", orderIdValidator, validate, order.reorder);

export default router;
