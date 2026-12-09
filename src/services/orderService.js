import Cart from "../models/Cart.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import ApiError from "../utils/ApiError.js";
import env from "../config/env.js";
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  ONLINE_PAYMENT_METHODS,
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
} from "../constants/index.js";
import {
  generateOrderNumber,
  isValidObjectId,
  parsePagination,
  buildPagination,
  qs,
} from "../utils/helpers.js";
import { priceItems, summarize } from "./pricingService.js";
import { deliveryAreaMessage, isDeliveryCity } from "../utils/deliveryArea.js";
import { reserveStock } from "./inventoryService.js";
import { consumeCoupon, releaseCoupon } from "./couponService.js";
import { initiatePayment, isMethodEnabled, getAvailablePaymentMethods } from "./paymentService.js";
import { transitionOrder } from "./orderLifecycle.js";
import { notifyOrderPlaced, notifyCustomerCancelled } from "./orderNotifications.js";
import { addToCart, getCart } from "./cartService.js";

const ADDRESS_FIELDS = [
  "fullName",
  "phone",
  "addressLine",
  "area",
  "city",
  "province",
  "postalCode",
  "landmark",
  "location",
];

const resolveShippingAddress = (user, { addressId, shippingAddress }) => {
  let source;
  if (addressId) {
    source = user.addresses.id(addressId);
    if (!source) throw new ApiError(404, "Saved address not found");
  } else if (shippingAddress) {
    source = shippingAddress;
  } else {
    source = user.addresses.find((a) => a.isDefault) || user.addresses[0];
    if (!source) throw new ApiError(400, "Please provide a delivery address");
  }
  if (!isDeliveryCity(source.city)) {
    throw new ApiError(400, `${deliveryAreaMessage()}. Please choose or add an address there.`);
  }
  const out = { country: "Pakistan" };
  for (const k of ADDRESS_FIELDS) if (source[k] !== undefined) out[k] = source[k];
  return out;
};

/* =====================================================================
   CHECKOUT
   1. Price the cart from the DB (never trust client prices)
   2. Validate address, payment method, min order, COD limit, coupon
   3. Atomically reserve stock  ← this is what decreases product stock
   4. Save order (rolls stock back if saving fails)
   5. Clear cart, notify, and for JazzCash/Easypaisa return the
      gateway redirect payload
   ===================================================================== */
export const createOrder = async (userId, { addressId, shippingAddress, paymentMethod, customerNote = "" }) => {
  const method = paymentMethod || PAYMENT_METHODS.COD;
  if (!isMethodEnabled(method)) throw new ApiError(400, `${method} is not available right now`);

  const [user, cart] = await Promise.all([User.findById(userId), Cart.findOne({ userId })]);
  if (!user) throw new ApiError(404, "User not found");
  if (!cart || cart.items.length === 0) throw new ApiError(400, "Your cart is empty");

  const address = resolveShippingAddress(user, { addressId, shippingAddress });

  const { lines, issues } = await priceItems(cart.items);
  if (issues.length) {
    throw new ApiError(409, "Some items in your cart need attention", issues);
  }

  const totals = await summarize(lines, { couponCode: cart.couponCode, userId, strictCoupon: true });

  if (totals.itemsTotal < env.MIN_ORDER_AMOUNT) {
    throw new ApiError(400, `Minimum order amount is Rs. ${env.MIN_ORDER_AMOUNT}`);
  }
  if (method === PAYMENT_METHODS.COD && totals.total > env.COD_MAX_ORDER_AMOUNT) {
    throw new ApiError(
      400,
      `Cash on Delivery is available for orders up to Rs. ${env.COD_MAX_ORDER_AMOUNT}. Please pay online.`
    );
  }

  const isOnline = ONLINE_PAYMENT_METHODS.includes(method);
  const order = new Order({
    orderNumber: generateOrderNumber(),
    userId,
    items: lines.map((l) => ({
      productId: l.productId,
      productName: l.name,
      image: l.image,
      sku: l.sku,
      unit: l.unit,
      unitValue: l.unitValue,
      quantity: l.quantity,
      price: l.price,
      discount: l.discount,
      finalPrice: l.finalPrice,
      subtotal: l.lineTotal,
    })),
    subtotal: totals.subtotal,
    discount: totals.discount,
    couponCode: totals.couponDiscount > 0 ? totals.couponCode : null,
    couponDiscount: totals.couponDiscount,
    deliveryFee: totals.deliveryFee,
    total: totals.total,
    shippingAddress: address,
    customerNote,
    payment: {
      method,
      status: PAYMENT_STATUS.PENDING,
      ...(isOnline && { expiresAt: new Date(Date.now() + env.PAYMENT_TIMEOUT_MINUTES * 60 * 1000) }),
    },
    orderStatus: ORDER_STATUS.PENDING,
    statusHistory: [{ status: ORDER_STATUS.PENDING, note: "Order placed", changedBy: userId }],
  });

  // Validate the document before touching inventory
  await order.validate();

  const reserved = await reserveStock(order.items, { orderId: order._id });

  try {
    if (order.couponCode) await consumeCoupon(order.couponCode);
  } catch (err) {
    await rollbackReservation(reserved);
    throw err;
  }

  try {
    await saveWithUniqueNumber(order);
  } catch (err) {
    await rollbackReservation(reserved);
    if (order.couponCode) await releaseCoupon(order.couponCode);
    throw err;
  }

  // Atomic update (not cart.save()) so a concurrent cart change can't fail this after the order exists
  await Cart.updateOne({ _id: cart._id }, { $set: { items: [], couponCode: null }, $inc: { __v: 1 } });

  notifyOrderPlaced(order);

  let paymentRequest = null;
  if (isOnline) {
    try {
      paymentRequest = await initiatePayment(userId, order._id);
    } catch (err) {
      // Order is still reserved; customer can retry from "My orders"
      console.error("⚠️  Payment initiation failed:", err.message);
    }
  }

  return { order: order.toObject(), paymentRequest };
};

/* Put reserved units back if the order could not be saved */
const rollbackReservation = (reserved) =>
  Promise.all(
    reserved.map((r) =>
      Product.updateOne({ _id: r.productId }, { $inc: { stock: r.quantity, soldCount: -r.quantity } })
    )
  );

/* Order numbers are random; on the rare collision, draw a new one */
const saveWithUniqueNumber = async (order, attempts = 3) => {
  for (let i = 0; i < attempts; i++) {
    try {
      return await order.save();
    } catch (err) {
      if (err.code === 11000 && err.keyPattern?.orderNumber && i < attempts - 1) {
        order.orderNumber = generateOrderNumber();
        continue;
      }
      throw err;
    }
  }
};

/* Checkout preview — totals + which payment methods can be used */
export const getCheckoutSummary = async (userId) => {
  const cart = await Cart.findOne({ userId });
  if (!cart || cart.items.length === 0) throw new ApiError(400, "Your cart is empty");
  const { lines, issues } = await priceItems(cart.items);
  const totals = await summarize(lines, { couponCode: cart.couponCode, userId });
  const paymentMethods = getAvailablePaymentMethods().map((m) => ({
    ...m,
    enabled: m.enabled && (m.method !== PAYMENT_METHODS.COD || totals.total <= env.COD_MAX_ORDER_AMOUNT),
  }));
  return { items: lines, issues, ...totals, paymentMethods };
};

/* ============================ Customer views ============================ */

export const listMyOrders = async (userId, query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const filter = { userId };
  const status = qs(query.status);
  if (status && Object.values(ORDER_STATUS).includes(status)) filter.orderStatus = status;

  const [total, items] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
};

export const getMyOrderById = async (userId, orderId) => {
  if (!isValidObjectId(String(orderId))) throw new ApiError(400, "Invalid order id");
  const order = await Order.findOne({ _id: orderId, userId }).lean();
  if (!order) throw new ApiError(404, "Order not found");
  return order;
};

export const cancelMyOrder = async (userId, orderId, reason = "") => {
  if (!isValidObjectId(String(orderId))) throw new ApiError(400, "Invalid order id");
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) throw new ApiError(404, "Order not found");

  if (!CUSTOMER_CANCELLABLE_STATUSES.includes(order.orderStatus)) {
    throw new ApiError(400, "This order can no longer be cancelled. Please contact support.");
  }

  const updated = await transitionOrder(order, ORDER_STATUS.CANCELLED, {
    actor: "customer",
    changedBy: userId,
    note: "Cancelled by customer",
    cancelReason: reason || "Cancelled by customer",
  });
  notifyCustomerCancelled(updated);
  return updated.toObject();
};

/* "Buy again" — put a past order's items back into the cart */
export const reorder = async (userId, orderId) => {
  const order = await getMyOrderById(userId, orderId);
  const skipped = [];
  let cart = null;
  for (const it of order.items) {
    try {
      cart = await addToCart(userId, { productId: String(it.productId), quantity: it.quantity });
    } catch (err) {
      skipped.push({ productId: it.productId, name: it.productName, reason: err.message });
    }
  }
  if (!cart) cart = await getCart(userId);
  return { cart, skipped };
};
