import Order from "../models/Order.js";
import Payment from "../models/Payment.js";
import ApiError from "../utils/ApiError.js";
import {
  ORDER_STATUS,
  ORDER_STATUS_TRANSITIONS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  STOCK_RELEASED_STATUSES,
} from "../constants/index.js";
import {
  escapeRegex,
  isValidObjectId,
  parsePagination,
  buildPagination,
  qs,
} from "../utils/helpers.js";
import { transitionOrder } from "./orderLifecycle.js";
import { verifyOrderPayment } from "./paymentService.js";
import { notifyUser } from "./notificationService.js";
import { NOTIFICATION_TYPES } from "../constants/index.js";

const assertId = (id) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid order id");
};

export const listAllOrders = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20 });
  const filter = {};

  const status = qs(query.status);
  if (status && Object.values(ORDER_STATUS).includes(status)) filter.orderStatus = status;

  const paymentStatus = qs(query.paymentStatus);
  if (paymentStatus && Object.values(PAYMENT_STATUS).includes(paymentStatus)) filter["payment.status"] = paymentStatus;

  const paymentMethod = qs(query.paymentMethod);
  if (paymentMethod && Object.values(PAYMENT_METHODS).includes(paymentMethod)) filter["payment.method"] = paymentMethod;

  const from = qs(query.from);
  const to = qs(query.to);
  if (from || to) {
    filter.createdAt = {};
    if (from && !isNaN(Date.parse(from))) filter.createdAt.$gte = new Date(from);
    if (to && !isNaN(Date.parse(to))) filter.createdAt.$lte = new Date(to);
  }

  // One customer's orders (admin customer profile)
  const userId = qs(query.userId);
  if (userId && isValidObjectId(userId)) filter.userId = userId;

  const search = qs(query.search);
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    const or = [
      { orderNumber: rx },
      { "shippingAddress.fullName": rx },
      { "shippingAddress.phone": rx },
      { "shippingAddress.city": rx },
    ];
    if (isValidObjectId(search)) or.push({ _id: search });
    filter.$or = or;
  }

  const [total, items] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("userId", "name email phone")
      .lean(),
  ]);

  return { items, pagination: buildPagination(page, limit, total) };
};

export const getOrderById = async (orderId) => {
  assertId(orderId);
  const order = await Order.findById(orderId)
    .select("+adminNote")
    .populate("userId", "name email phone")
    .populate("statusHistory.changedBy", "name role")
    .lean();
  if (!order) throw new ApiError(404, "Order not found");

  const payments = await Payment.find({ orderId }).sort({ createdAt: -1 }).lean();
  return {
    ...order,
    paymentAttempts: payments,
    allowedTransitions: ORDER_STATUS_TRANSITIONS[order.orderStatus] || [],
  };
};

export const updateOrderStatus = async (orderId, { status, note = "", cancelReason = "" }, adminId) => {
  assertId(orderId);
  const order = await transitionOrder(orderId, status, {
    note,
    cancelReason,
    changedBy: adminId,
    actor: "admin",
  });
  return order.toObject();
};

/* Manual payment actions: COD collected, refund completed, etc. */
export const updatePaymentStatus = async (orderId, { status, transactionId, note = "" }, adminId) => {
  assertId(orderId);
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");

  const current = order.payment.status;
  const allowed = {
    [PAYMENT_STATUS.PENDING]: [PAYMENT_STATUS.PAID],
    [PAYMENT_STATUS.FAILED]: [PAYMENT_STATUS.PAID],
    [PAYMENT_STATUS.PAID]: [PAYMENT_STATUS.REFUND_PENDING, PAYMENT_STATUS.REFUNDED],
    [PAYMENT_STATUS.REFUND_PENDING]: [PAYMENT_STATUS.REFUNDED],
    [PAYMENT_STATUS.REFUNDED]: [],
  }[current];

  if (!allowed.includes(status)) {
    throw new ApiError(400, `Cannot change payment from "${current}" to "${status}"`);
  }

  const set = { "payment.status": status };
  if (status === PAYMENT_STATUS.PAID) {
    set["payment.paidAt"] = new Date();
    if (transactionId) set["payment.transactionId"] = transactionId;
  }

  const updated = await Order.findOneAndUpdate(
    { _id: orderId, "payment.status": current },
    {
      $set: set,
      $push: { statusHistory: { status: `payment_${status}`, note, changedBy: adminId } },
    },
    { returnDocument: "after" }
  );
  if (!updated) throw new ApiError(409, "Payment was updated by someone else. Please refresh.");

  if (status === PAYMENT_STATUS.REFUNDED) {
    notifyUser(updated.userId, {
      type: NOTIFICATION_TYPES.PAYMENT,
      title: "Refund processed",
      body: `Your refund of Rs. ${updated.total} for order ${updated.orderNumber} has been processed.`,
      data: { orderId: updated._id, screen: "order" },
    });
  }
  return updated.toObject();
};

/* Ask the gateway again (e.g. customer says "I paid") */
export const recheckPayment = async (orderId) => {
  assertId(orderId);
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  if (order.payment.method === PAYMENT_METHODS.COD) throw new ApiError(400, "COD orders have no gateway payment");
  const { order: fresh, status } = await verifyOrderPayment(order);
  return { status, payment: (fresh || order).payment };
};

export const updateAdminNote = async (orderId, adminNote = "") => {
  assertId(orderId);
  const order = await Order.findByIdAndUpdate(
    orderId,
    { $set: { adminNote } },
    { returnDocument: "after" }
  ).select("+adminNote");
  if (!order) throw new ApiError(404, "Order not found");
  return order.toObject();
};

/**
 * Orders are financial records — only cancelled/returned orders
 * (whose stock was already released) may be deleted.
 */
export const deleteOrder = async (orderId) => {
  assertId(orderId);
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  if (!STOCK_RELEASED_STATUSES.includes(order.orderStatus)) {
    throw new ApiError(400, "Only cancelled or returned orders can be deleted. Cancel the order first.");
  }
  if (order.payment.status === PAYMENT_STATUS.REFUND_PENDING) {
    throw new ApiError(400, "This order has a pending refund and cannot be deleted");
  }
  await order.deleteOne();
  return { message: "Order deleted", _id: orderId };
};

export const getOrderStats = async () => {
  const [statusAgg, revenueAgg, paymentAgg] = await Promise.all([
    Order.aggregate([{ $group: { _id: "$orderStatus", count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { "payment.status": PAYMENT_STATUS.PAID, orderStatus: { $nin: STOCK_RELEASED_STATUSES } } },
      { $group: { _id: null, total: { $sum: "$total" } } },
    ]),
    Order.aggregate([
      { $match: { orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
      { $group: { _id: "$payment.method", count: { $sum: 1 }, amount: { $sum: "$total" } } },
    ]),
  ]);

  const counts = Object.fromEntries(Object.values(ORDER_STATUS).map((s) => [s, 0]));
  statusAgg.forEach((row) => {
    if (row._id in counts) counts[row._id] = row.count;
  });

  return {
    totalOrders: Object.values(counts).reduce((a, b) => a + b, 0),
    counts,
    revenue: +(revenueAgg[0]?.total || 0).toFixed(2),
    byPaymentMethod: paymentAgg.map((r) => ({ method: r._id, count: r.count, amount: +r.amount.toFixed(2) })),
  };
};
