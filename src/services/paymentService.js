import Order from "../models/Order.js";
import Payment from "../models/Payment.js";
import User from "../models/User.js";
import ApiError from "../utils/ApiError.js";
import env from "../config/env.js";
import * as jazzcash from "./payments/jazzcash.js";
import * as easypaisa from "./payments/easypaisa.js";
import {
  ORDER_STATUS,
  ONLINE_PAYMENT_METHODS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
} from "../constants/index.js";
import { isValidObjectId, roundMoney } from "../utils/helpers.js";
import { transitionOrder } from "./orderLifecycle.js";
import { notifyPaymentSuccess, notifyPaymentFailed } from "./orderNotifications.js";
import { notifyAdmins } from "./notificationService.js";
import { NOTIFICATION_TYPES } from "../constants/index.js";

const gateways = {
  [PAYMENT_METHODS.JAZZCASH]: jazzcash,
  [PAYMENT_METHODS.EASYPAISA]: easypaisa,
};

const callbackUrl = (method) => `${env.API_URL}/api/v1/payments/${method}/callback`;

/* Where the customer's browser lands after paying */
export const frontendResultUrl = (orderId, status) =>
  `${env.CLIENT_URL}/payment/result?orderId=${orderId || ""}&status=${status}`;

/* Payment methods currently usable (exposed to the frontend checkout) */
export const getAvailablePaymentMethods = () => [
  { method: PAYMENT_METHODS.COD, label: "Cash on Delivery", enabled: true, maxAmount: env.COD_MAX_ORDER_AMOUNT },
  { method: PAYMENT_METHODS.JAZZCASH, label: "JazzCash", enabled: jazzcash.isConfigured() },
  { method: PAYMENT_METHODS.EASYPAISA, label: "Easypaisa", enabled: easypaisa.isConfigured() },
];

export const isMethodEnabled = (method) =>
  method === PAYMENT_METHODS.COD || Boolean(gateways[method]?.isConfigured());

/* =====================================================================
   Start (or retry) an online payment for an order.
   Returns { actionUrl, method, fields } — the frontend builds a hidden
   <form> with these fields and submits it to redirect the customer.
   ===================================================================== */
export const initiatePayment = async (userId, orderId) => {
  if (!isValidObjectId(String(orderId))) throw new ApiError(400, "Invalid order id");
  const order = await Order.findById(orderId);
  if (!order || String(order.userId) !== String(userId)) throw new ApiError(404, "Order not found");

  const method = order.payment.method;
  if (!ONLINE_PAYMENT_METHODS.includes(method)) throw new ApiError(400, "This order is Cash on Delivery");
  if (order.payment.status === PAYMENT_STATUS.PAID) throw new ApiError(400, "This order is already paid");
  if (order.orderStatus !== ORDER_STATUS.PENDING) throw new ApiError(400, "This order can no longer be paid");
  if (order.payment.expiresAt && order.payment.expiresAt < new Date()) {
    throw new ApiError(400, "Payment window has expired. Please place the order again.");
  }

  const gateway = gateways[method];
  if (!gateway.isConfigured()) throw new ApiError(503, `${method} is temporarily unavailable`);

  const user = await User.findById(userId).select("email phone");
  const ref = gateway.generateRef();

  const request = gateway.buildCheckoutRequest({
    ref,
    amount: order.total,
    orderId: order._id,
    orderNumber: order.orderNumber,
    description: `${env.STORE_NAME} order ${order.orderNumber}`,
    expiresAt: order.payment.expiresAt,
    returnUrl: callbackUrl(method),
    email: user?.email,
    phone: order.shippingAddress.phone || user?.phone,
  });

  await Payment.create({
    orderId: order._id,
    userId,
    method,
    gatewayRef: ref,
    amount: order.total,
  });

  await Order.updateOne(
    { _id: order._id },
    { $set: { "payment.gatewayRef": ref }, $inc: { "payment.attempts": 1 } }
  );

  return { orderId: order._id, orderNumber: order.orderNumber, amount: order.total, ...request };
};

/* =====================================================================
   Apply a verified gateway result. Idempotent: callbacks, IPNs and the
   expiry job may all report the same payment.
   ===================================================================== */
const applyGatewayResult = async (ref, result) => {
  const attempt = await Payment.findOne({ gatewayRef: ref });
  if (!attempt) throw new ApiError(404, "Unknown payment reference");

  const order = await Order.findById(attempt.orderId);
  if (!order) throw new ApiError(404, "Order not found");

  if (attempt.status === "initiated" || (attempt.status !== "success" && result.status === "paid")) {
    attempt.status = result.status === "paid" ? "success" : result.status === "failed" ? "failed" : "initiated";
    attempt.transactionId = result.transactionId || attempt.transactionId;
    attempt.responseCode = result.responseCode || "";
    attempt.responseMessage = result.responseMessage || "";
    attempt.rawResponse = result.raw || null;
    await attempt.save();
  }

  if (result.status === "paid") {
    // Never trust a success for the wrong amount
    if (result.amount !== undefined && roundMoney(result.amount) !== roundMoney(order.total)) {
      console.error(`🚨 Amount mismatch on ${ref}: paid ${result.amount}, order ${order.total}`);
      notifyAdmins({
        type: NOTIFICATION_TYPES.PAYMENT,
        title: "Payment amount mismatch",
        body: `Order ${order.orderNumber}: gateway reported Rs. ${result.amount}, expected Rs. ${order.total}. Check manually.`,
        data: { orderId: order._id, link: `/admin/orders/${order._id}` },
      });
      return { order, status: "failed" };
    }

    const paid = await Order.findOneAndUpdate(
      { _id: order._id, "payment.status": { $in: [PAYMENT_STATUS.PENDING, PAYMENT_STATUS.FAILED] } },
      {
        $set: {
          "payment.status":
            order.orderStatus === ORDER_STATUS.CANCELLED ? PAYMENT_STATUS.REFUND_PENDING : PAYMENT_STATUS.PAID,
          "payment.paidAt": new Date(),
          "payment.transactionId": result.transactionId,
          "payment.gatewayRef": ref,
          "payment.failureReason": "",
        },
        $push: { statusHistory: { status: "payment_received", note: `${order.payment.method} ${result.transactionId || ""}`.trim() } },
      },
      { returnDocument: "after" }
    );

    if (paid) {
      if (paid.orderStatus === ORDER_STATUS.CANCELLED) {
        // Paid after the order timed out — money must be returned
        notifyAdmins({
          type: NOTIFICATION_TYPES.PAYMENT,
          title: "Late payment on cancelled order",
          body: `Order ${paid.orderNumber} was paid after it expired. Refund Rs. ${paid.total} to the customer.`,
          data: { orderId: paid._id, link: `/admin/orders/${paid._id}` },
        });
      } else {
        notifyPaymentSuccess(paid);
      }
      return { order: paid, status: "success" };
    }
    return { order, status: order.payment.status === PAYMENT_STATUS.PAID ? "success" : "failed" };
  }

  if (result.status === "failed" && order.payment.status === PAYMENT_STATUS.PENDING) {
    const failed = await Order.findOneAndUpdate(
      { _id: order._id, "payment.status": PAYMENT_STATUS.PENDING, "payment.gatewayRef": ref },
      { $set: { "payment.status": PAYMENT_STATUS.FAILED, "payment.failureReason": result.responseMessage || "" } },
      { returnDocument: "after" }
    );
    if (failed) notifyPaymentFailed(failed, result.responseMessage);
    return { order: failed || order, status: "failed" };
  }

  return { order, status: result.status === "failed" ? "failed" : "pending" };
};

/* ============================ JazzCash ============================ */
export const handleJazzcashCallback = async (body) => {
  const parsed = jazzcash.parseCallback(body);
  if (!parsed.valid) {
    console.error("🚨 JazzCash callback with invalid secure hash", { ref: parsed.ref });
    return frontendResultUrl(body.ppmpf_1, "failed");
  }
  const { order, status } = await applyGatewayResult(parsed.ref, parsed);
  return frontendResultUrl(order._id, status);
};

/* ============================ Easypaisa ============================ */
/* Returns either { html } (intermediate confirm page) or { redirect } */
export const handleEasypaisaCallback = async (query) => {
  if (query.auth_token) {
    return { html: easypaisa.confirmForm(query.auth_token, callbackUrl(PAYMENT_METHODS.EASYPAISA)) };
  }

  const ref = query.orderRefNumber || query.orderRefNum;
  if (!ref) return { redirect: frontendResultUrl("", "failed") };

  // The redirect itself is unsigned — ask Easypaisa what really happened
  let result;
  try {
    result = await easypaisa.inquire(ref);
  } catch (err) {
    console.error("⚠️  Easypaisa inquiry failed:", err.message);
    const attempt = await Payment.findOne({ gatewayRef: ref });
    return { redirect: frontendResultUrl(attempt?.orderId, "pending") };
  }
  const { order, status } = await applyGatewayResult(ref, result);
  return { redirect: frontendResultUrl(order._id, status) };
};

/* Easypaisa IPN — server-to-server; we still verify via inquiry */
export const handleEasypaisaIpn = async (payload) => {
  const ref = payload.orderRefNumber || payload.order_id || payload.orderId;
  if (!ref) throw new ApiError(400, "Missing order reference");
  const result = await easypaisa.inquire(ref);
  await applyGatewayResult(ref, result);
  return { received: true };
};

/* Server-side re-check of the latest attempt (used by job + "verify" button) */
export const verifyOrderPayment = async (order) => {
  const gateway = gateways[order.payment.method];
  const ref = order.payment.gatewayRef;
  if (!gateway || !ref || !gateway.isConfigured()) return { status: "pending" };
  try {
    const result = await gateway.inquire(ref);
    return await applyGatewayResult(ref, result);
  } catch (err) {
    console.error(`⚠️  Payment inquiry failed for ${ref}:`, err.message);
    return { status: "pending" };
  }
};

export const getPaymentStatus = async (userId, orderId) => {
  if (!isValidObjectId(String(orderId))) throw new ApiError(400, "Invalid order id");
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) throw new ApiError(404, "Order not found");

  if (order.payment.status === PAYMENT_STATUS.PENDING && order.payment.gatewayRef) {
    const { order: fresh } = await verifyOrderPayment(order);
    if (fresh) return { orderId: fresh._id, orderStatus: fresh.orderStatus, payment: fresh.payment };
  }
  return { orderId: order._id, orderStatus: order.orderStatus, payment: order.payment };
};

/* =====================================================================
   Job: cancel online orders whose payment window expired, releasing
   their reserved stock. Checks the gateway first so a payment that
   succeeded but whose callback was lost is not cancelled.
   ===================================================================== */
export const expireUnpaidOrders = async () => {
  const stale = await Order.find({
    "payment.method": { $in: ONLINE_PAYMENT_METHODS },
    "payment.status": { $in: [PAYMENT_STATUS.PENDING, PAYMENT_STATUS.FAILED] },
    "payment.expiresAt": { $lt: new Date() },
    orderStatus: ORDER_STATUS.PENDING,
  }).limit(100);

  let cancelled = 0;
  for (const order of stale) {
    const { status } = await verifyOrderPayment(order);
    if (status === "success") continue;
    try {
      await transitionOrder(order._id, ORDER_STATUS.CANCELLED, {
        actor: "system",
        note: "Payment not completed in time",
        cancelReason: "Payment not completed in time",
      });
      await Payment.updateMany({ orderId: order._id, status: "initiated" }, { $set: { status: "expired" } });
      cancelled++;
    } catch (err) {
      // 400/409: order changed meanwhile (paid, cancelled by customer…) — skip
      if (err.statusCode !== 409 && err.statusCode !== 400) console.error("⚠️  expire job:", err.message);
    }
  }
  return { checked: stale.length, cancelled };
};
