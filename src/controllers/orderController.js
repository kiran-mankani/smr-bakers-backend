import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as orderService from "../services/orderService.js";
import { getReceiptLink } from "../services/receiptService.js";

const ok = (res, data, message, status = 200) => res.status(status).json(new ApiResponse(status, data, message));

export const checkoutSummary = asyncHandler(async (req, res) =>
  ok(res, await orderService.getCheckoutSummary(req.user._id), "Checkout summary")
);

/* Response: { order, paymentRequest }
   paymentRequest is null for COD; for JazzCash/Easypaisa it holds
   { actionUrl, method, fields } to auto-submit as an HTML form. */
export const create = asyncHandler(async (req, res) =>
  ok(res, await orderService.createOrder(req.user._id, req.body), "Order placed", 201)
);

export const getMyOrders = asyncHandler(async (req, res) =>
  ok(res, await orderService.listMyOrders(req.user._id, req.query), "Orders fetched")
);

export const getMyOrder = asyncHandler(async (req, res) =>
  ok(res, await orderService.getMyOrderById(req.user._id, req.params.id), "Order fetched")
);

/* Signed, short-lived link to download the PDF receipt */
export const receipt = asyncHandler(async (req, res) =>
  ok(res, await getReceiptLink(req.params.id, { userId: req.user._id }), "Receipt link")
);

export const cancel = asyncHandler(async (req, res) =>
  ok(res, await orderService.cancelMyOrder(req.user._id, req.params.id, req.body.reason), "Order cancelled")
);

export const reorder = asyncHandler(async (req, res) =>
  ok(res, await orderService.reorder(req.user._id, req.params.id), "Items added to cart")
);
