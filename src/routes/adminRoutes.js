import { Router } from "express";
import * as admin from "../controllers/adminController.js";
import * as adminOrder from "../controllers/adminOrderController.js";
import {
  updateStatusValidator,
  updatePaymentValidator,
  adminNoteValidator,
} from "../validators/adminOrderValidator.js";
import {
  blockUserValidator,
  adjustStockValidator,
  broadcastValidator,
  createCouponValidator,
  updateCouponValidator,
  reviewVisibilityValidator,
} from "../validators/adminValidator.js";
import { orderIdValidator } from "../validators/orderValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect, authorize } from "../middleware/authMiddleware.js";
import { USER_ROLES } from "../constants/index.js";

const router = Router();

router.use(protect, authorize(USER_ROLES.ADMIN));

router.get("/me", admin.getMe);

/* Dashboard & reports */
router.get("/dashboard", admin.getDashboard);
router.get("/reports/sales", admin.getSalesReport); // ?from&to&groupBy=day|month

/* Users */
router.get("/users", admin.getUsers); // ?search&role&status=active|blocked
router.get("/users/:id", admin.getUser);
router.patch("/users/:id/block", blockUserValidator, validate, admin.blockUser);

/* Orders */
router.get("/orders", adminOrder.getOrders); // ?status&paymentStatus&paymentMethod&from&to&search&userId
router.get("/orders/statistics", adminOrder.getOrderStatistics);
router.get("/orders/:id", orderIdValidator, validate, adminOrder.getOrder);
router.get("/orders/:id/receipt", orderIdValidator, validate, adminOrder.getReceipt);
router.put("/orders/:id/status", updateStatusValidator, validate, adminOrder.putOrderStatus);
router.put("/orders/:id/payment", updatePaymentValidator, validate, adminOrder.putPaymentStatus);
router.post("/orders/:id/payment/recheck", orderIdValidator, validate, adminOrder.recheckPayment);
router.put("/orders/:id/note", adminNoteValidator, validate, adminOrder.putAdminNote);
router.delete("/orders/:id", orderIdValidator, validate, adminOrder.removeOrder);

/* Inventory */
router.get("/inventory/low-stock", admin.getLowStock);
router.get("/inventory/logs", admin.getInventoryLogs); // ?productId
router.patch("/inventory/:productId/adjust", adjustStockValidator, validate, admin.adjustStock);

/* Coupons */
router.get("/coupons", admin.getCoupons);
router.get("/coupons/:id", admin.getCoupon);
router.post("/coupons", createCouponValidator, validate, admin.createCoupon);
router.put("/coupons/:id", updateCouponValidator, validate, admin.updateCoupon);
router.delete("/coupons/:id", admin.deleteCoupon);

/* Reviews moderation */
router.get("/reviews", admin.getReviews);
router.patch("/reviews/:id/visibility", reviewVisibilityValidator, validate, admin.setReviewVisibility);

/* Notifications */
router.post("/notifications/broadcast", broadcastValidator, validate, admin.broadcast);

/* Maintenance */
router.post("/jobs/expire-payments", admin.runPaymentExpiry);

export default router;
