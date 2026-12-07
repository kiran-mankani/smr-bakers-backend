import Order from "../models/Order.js";
import ApiError from "../utils/ApiError.js";
import {
  ORDER_STATUS,
  ORDER_STATUS_TRANSITIONS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
} from "../constants/index.js";
import { releaseOrderStock } from "./inventoryService.js";
import { releaseCoupon } from "./couponService.js";
import { notifyOrderStatus } from "./orderNotifications.js";
import { stampReceiptInBackground } from "./receiptService.js";

/* =====================================================================
   The ONLY place an order's status changes. Guarantees:
   - transition is allowed (ORDER_STATUS_TRANSITIONS)
   - update is atomic: conditioned on the status we validated against,
     so two admins / admin + customer can't race each other
   - side effects (stock, coupon, payment state, history, push) always
     happen together
   ===================================================================== */
export const transitionOrder = async (
  orderOrId,
  toStatus,
  { note = "", changedBy = null, actor = "admin", cancelReason = "", notify = true } = {}
) => {
  // Accept a loaded order document or an id (ObjectId is also an "object", so check the doc shape)
  const order = orderOrId?.orderStatus ? orderOrId : await Order.findById(orderOrId);
  if (!order) throw new ApiError(404, "Order not found");

  const from = order.orderStatus;
  if (from === toStatus) throw new ApiError(400, `Order is already ${toStatus.replace(/_/g, " ")}`);

  const allowed = ORDER_STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(toStatus)) {
    throw new ApiError(
      400,
      `Cannot change order from "${from}" to "${toStatus}". Allowed: ${allowed.join(", ") || "none"}`
    );
  }

  const isOnline = order.payment.method !== PAYMENT_METHODS.COD;
  const isPaid = order.payment.status === PAYMENT_STATUS.PAID;

  // An online order can't be processed until the money is in
  if (toStatus === ORDER_STATUS.CONFIRMED && isOnline && !isPaid) {
    throw new ApiError(400, "Online payment has not been received for this order yet");
  }

  const now = new Date();
  const set = { orderStatus: toStatus };

  if (toStatus === ORDER_STATUS.DELIVERED) {
    set.deliveredAt = now;
    // Cash collected by the rider
    if (!isOnline && !isPaid) {
      set["payment.status"] = PAYMENT_STATUS.PAID;
      set["payment.paidAt"] = now;
    }
  }

  if (toStatus === ORDER_STATUS.CANCELLED) {
    set.cancelledAt = now;
    set.cancelledBy = actor;
    set.cancelReason = cancelReason || note;
  }

  if ((toStatus === ORDER_STATUS.CANCELLED || toStatus === ORDER_STATUS.RETURNED) && isPaid) {
    set["payment.status"] = PAYMENT_STATUS.REFUND_PENDING;
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, orderStatus: from },
    {
      $set: set,
      $push: { statusHistory: { status: toStatus, note, changedBy, at: now } },
    },
    { returnDocument: "after" }
  );
  if (!updated) throw new ApiError(409, "Order was updated by someone else. Please refresh and try again.");

  if (toStatus === ORDER_STATUS.CANCELLED || toStatus === ORDER_STATUS.RETURNED) {
    await releaseOrderStock(
      updated._id,
      toStatus === ORDER_STATUS.RETURNED ? "order_returned" : "order_cancelled",
      changedBy
    );
    if (toStatus === ORDER_STATUS.CANCELLED) await releaseCoupon(updated.couponCode);
  }

  // Existing receipt gets the CANCELLED stamp
  if (toStatus === ORDER_STATUS.CANCELLED) stampReceiptInBackground(updated);

  if (notify) notifyOrderStatus(updated);
  return updated;
};
