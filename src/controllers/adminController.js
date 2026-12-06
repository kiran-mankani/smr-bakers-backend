import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as adminService from "../services/adminService.js";
import * as inventoryService from "../services/inventoryService.js";
import * as couponService from "../services/couponService.js";
import * as reviewService from "../services/reviewService.js";
import * as notificationService from "../services/notificationService.js";
import { expireUnpaidOrders } from "../services/paymentService.js";

const ok = (res, data, message, status = 200) => res.status(status).json(new ApiResponse(status, data, message));

/* Confirms the caller is an authenticated admin (used by frontend guard) */
export const getMe = asyncHandler(async (req, res) => ok(res, req.user.toSafeObject(), "Admin verified"));

/* ============ Dashboard & reports ============ */
export const getDashboard = asyncHandler(async (req, res) =>
  ok(res, await adminService.getAdminDashboardStats(), "Dashboard data fetched")
);
export const getSalesReport = asyncHandler(async (req, res) =>
  ok(res, await adminService.getSalesReport(req.query), "Sales report fetched")
);

/* ============ Users ============ */
export const getUsers = asyncHandler(async (req, res) => ok(res, await adminService.listUsers(req.query), "Users fetched"));
export const getUser = asyncHandler(async (req, res) => ok(res, await adminService.getUserById(req.params.id), "User fetched"));
export const blockUser = asyncHandler(async (req, res) => {
  const { blocked, reason } = req.body;
  const data = await adminService.setUserBlocked(req.params.id, blocked, reason, req.user._id);
  ok(res, data, blocked ? "User blocked" : "User unblocked");
});

/* ============ Inventory ============ */
export const getLowStock = asyncHandler(async (req, res) =>
  ok(res, await inventoryService.listLowStock(req.query), "Low stock products fetched")
);
export const getInventoryLogs = asyncHandler(async (req, res) =>
  ok(res, await inventoryService.listInventoryLogs(req.query), "Inventory logs fetched")
);
export const adjustStock = asyncHandler(async (req, res) =>
  ok(res, await inventoryService.adjustStock(req.params.productId, req.body, req.user._id), "Stock updated")
);

/* ============ Coupons ============ */
export const getCoupons = asyncHandler(async (req, res) => ok(res, await couponService.listCoupons(req.query), "Coupons fetched"));
export const getCoupon = asyncHandler(async (req, res) => ok(res, await couponService.getCoupon(req.params.id), "Coupon fetched"));
export const createCoupon = asyncHandler(async (req, res) =>
  ok(res, await couponService.createCoupon(req.body), "Coupon created", 201)
);
export const updateCoupon = asyncHandler(async (req, res) =>
  ok(res, await couponService.updateCoupon(req.params.id, req.body), "Coupon updated")
);
export const deleteCoupon = asyncHandler(async (req, res) => {
  const data = await couponService.deleteCoupon(req.params.id);
  ok(res, data, data.message);
});

/* ============ Reviews moderation ============ */
export const getReviews = asyncHandler(async (req, res) => ok(res, await reviewService.listAllReviews(req.query), "Reviews fetched"));
export const setReviewVisibility = asyncHandler(async (req, res) =>
  ok(res, await reviewService.setReviewVisibility(req.params.id, req.body.isVisible), "Review updated")
);

/* ============ Notifications ============ */
export const broadcast = asyncHandler(async (req, res) =>
  ok(res, await notificationService.broadcastNotification(req.body), "Broadcast sent")
);

/* ============ Maintenance ============ */
/* Manual trigger (or point an external cron at it when running serverless) */
export const runPaymentExpiry = asyncHandler(async (req, res) =>
  ok(res, await expireUnpaidOrders(), "Expired unpaid orders processed")
);
