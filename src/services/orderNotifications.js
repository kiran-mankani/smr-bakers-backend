import { notifyUser, notifyAdmins } from "./notificationService.js";
import { NOTIFICATION_TYPES } from "../constants/index.js";
import { issueReceiptInBackground } from "./receiptService.js";

/* =====================================================================
   Order-journey messages, in one place so copy is easy to change.
   All functions are fire-and-forget safe (notifyUser never throws).
   ===================================================================== */

const rs = (n) => `Rs. ${Number(n).toLocaleString("en-PK")}`;

const CUSTOMER_STATUS_MESSAGES = {
  confirmed: (o) => ({
    title: "Order confirmed ✅",
    body: `Your order ${o.orderNumber} has been confirmed and will be packed soon.`,
  }),
  packed: (o) => ({
    title: "Order packed 📦",
    body: `Your order ${o.orderNumber} is packed and ready for dispatch.`,
  }),
  out_for_delivery: (o) => ({
    title: "Out for delivery 🛵",
    body: `Your order ${o.orderNumber} is on the way!${
      o.payment.method === "cod" ? ` Please keep ${rs(o.total)} ready.` : ""
    }`,
  }),
  delivered: (o) => ({
    title: "Order delivered 🎉",
    body: `Your order ${o.orderNumber} has been delivered. Enjoy! Tap to rate your items.`,
  }),
  cancelled: (o) => ({
    title: "Order cancelled",
    body: `Your order ${o.orderNumber} has been cancelled.${o.cancelReason ? ` Reason: ${o.cancelReason}` : ""}${
      o.payment.status === "refund_pending" ? " Your refund is being processed." : ""
    }`,
  }),
  returned: (o) => ({
    title: "Return processed",
    body: `The return for order ${o.orderNumber} has been processed.`,
  }),
};

const orderData = (o) => ({ orderId: o._id, orderNumber: o.orderNumber, screen: "order" });

export const notifyOrderPlaced = (order) => {
  const isCod = order.payment.method === "cod";
  notifyUser(
    order.userId,
    {
      type: NOTIFICATION_TYPES.ORDER,
      title: isCod ? "Order placed 🛒" : "Complete your payment",
      body: isCod
        ? `Thanks! Your order ${order.orderNumber} of ${rs(order.total)} has been placed.`
        : `Your order ${order.orderNumber} is reserved. Complete the payment to confirm it.`,
      data: orderData(order),
    },
    { preference: "orderUpdates" }
  );

  if (isCod) {
    notifyAdminsNewOrder(order);
    issueReceiptInBackground(order); // PDF → Cloudinary → emailed to customer + admins
  }
};

export const notifyAdminsNewOrder = (order) =>
  notifyAdmins({
    type: NOTIFICATION_TYPES.ORDER,
    title: "New order received",
    body: `${order.orderNumber} — ${rs(order.total)} (${order.payment.method.toUpperCase()}) from ${
      order.shippingAddress.fullName
    }, ${order.shippingAddress.city}`,
    data: { ...orderData(order), link: `/admin/orders/${order._id}` },
  });

export const notifyOrderStatus = (order) => {
  const build = CUSTOMER_STATUS_MESSAGES[order.orderStatus];
  if (!build) return;
  notifyUser(
    order.userId,
    { type: NOTIFICATION_TYPES.ORDER, ...build(order), data: orderData(order) },
    { preference: "orderUpdates" }
  );
};

export const notifyPaymentSuccess = (order) => {
  notifyUser(order.userId, {
    type: NOTIFICATION_TYPES.PAYMENT,
    title: "Payment received 💳",
    body: `We received ${rs(order.total)} via ${order.payment.method === "jazzcash" ? "JazzCash" : "Easypaisa"} for order ${
      order.orderNumber
    }.`,
    data: orderData(order),
  });
  notifyAdminsNewOrder(order);
  issueReceiptInBackground(order); // online order is real once paid
};

export const notifyPaymentFailed = (order, reason = "") => {
  notifyUser(order.userId, {
    type: NOTIFICATION_TYPES.PAYMENT,
    title: "Payment failed",
    body: `Payment for order ${order.orderNumber} did not go through${reason ? ` (${reason})` : ""}. You can retry from your orders.`,
    data: orderData(order),
  });
};

export const notifyCustomerCancelled = (order) =>
  notifyAdmins({
    type: NOTIFICATION_TYPES.ORDER,
    title: "Order cancelled by customer",
    body: `${order.orderNumber} was cancelled by the customer.${order.cancelReason ? ` Reason: ${order.cancelReason}` : ""}`,
    data: { ...orderData(order), link: `/admin/orders/${order._id}` },
  });

export const notifyLowStock = (products) => {
  if (!products.length) return;
  const names = products
    .slice(0, 5)
    .map((p) => `${p.name} (${p.stock} left)`)
    .join(", ");
  notifyAdmins({
    type: NOTIFICATION_TYPES.STOCK,
    title: products.some((p) => p.stock === 0) ? "Out of stock alert" : "Low stock alert",
    body: products.length > 5 ? `${names} and ${products.length - 5} more` : names,
    data: { screen: "inventory", link: "/admin/inventory" },
  });
};
