import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as adminOrderService from "../services/adminOrderService.js";
import { getReceiptLink } from "../services/receiptService.js";

const ok = (res, data, message) => res.status(200).json(new ApiResponse(200, data, message));

export const getOrders = asyncHandler(async (req, res) => ok(res, await adminOrderService.listAllOrders(req.query), "Orders fetched"));

export const getOrder = asyncHandler(async (req, res) => ok(res, await adminOrderService.getOrderById(req.params.id), "Order fetched"));
export const getReceipt = asyncHandler(async (req, res) => ok(res, await getReceiptLink(req.params.id), "Receipt link"));

export const putOrderStatus = asyncHandler(async (req, res) =>
  ok(res, await adminOrderService.updateOrderStatus(req.params.id, req.body, req.user._id), "Order status updated")
);

export const putPaymentStatus = asyncHandler(async (req, res) =>
  ok(res, await adminOrderService.updatePaymentStatus(req.params.id, req.body, req.user._id), "Payment status updated")
);

export const recheckPayment = asyncHandler(async (req, res) =>
  ok(res, await adminOrderService.recheckPayment(req.params.id), "Payment re-checked with gateway")
);

export const putAdminNote = asyncHandler(async (req, res) =>
  ok(res, await adminOrderService.updateAdminNote(req.params.id, req.body.adminNote), "Note saved")
);

export const removeOrder = asyncHandler(async (req, res) => ok(res, await adminOrderService.deleteOrder(req.params.id), "Order deleted"));

export const getOrderStatistics = asyncHandler(async (req, res) =>
  ok(res, await adminOrderService.getOrderStats(), "Order statistics fetched")
);
