export const USER_ROLES = {
  CUSTOMER: "customer",
  ADMIN: "admin",
};

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL: 500,
};

export const RECORD_STATUS = {
  ACTIVE: "active",
  INACTIVE: "inactive",
};

/* ============================ Products ============================ */

export const PRODUCT_UNITS = ["piece", "kg", "g", "l", "ml", "pack", "dozen", "box", "bottle"];

/* ============================ Orders ============================ */

export const ORDER_STATUS = {
  PENDING: "pending", // placed; awaiting confirmation (or payment for online orders)
  CONFIRMED: "confirmed", // accepted by the store
  PACKED: "packed", // picked & packed
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
  RETURNED: "returned",
};

/* Which status an order may move to from its current status.
   Keeps admins from e.g. jumping "delivered" back to "pending". */
export const ORDER_STATUS_TRANSITIONS = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: ["returned"],
  cancelled: [],
  returned: [],
};

/* Statuses in which the customer may still cancel by themselves */
export const CUSTOMER_CANCELLABLE_STATUSES = ["pending", "confirmed"];

/* Statuses whose stock has already been given back to inventory */
export const STOCK_RELEASED_STATUSES = ["cancelled", "returned"];

/* ============================ Payments ============================ */

export const PAYMENT_METHODS = {
  COD: "cod",
  JAZZCASH: "jazzcash",
  EASYPAISA: "easypaisa",
};

export const ONLINE_PAYMENT_METHODS = [PAYMENT_METHODS.JAZZCASH, PAYMENT_METHODS.EASYPAISA];

export const PAYMENT_STATUS = {
  PENDING: "pending", // COD not yet collected / online not yet paid
  PAID: "paid",
  FAILED: "failed",
  REFUND_PENDING: "refund_pending", // paid online, then cancelled — refund manually
  REFUNDED: "refunded",
};

/* ============================ Coupons ============================ */

export const COUPON_TYPES = {
  PERCENTAGE: "percentage",
  FIXED: "fixed",
};

/* ============================ Notifications ============================ */

export const NOTIFICATION_TYPES = {
  ORDER: "order",
  PAYMENT: "payment",
  PROMOTION: "promotion",
  STOCK: "stock",
  ACCOUNT: "account",
  SYSTEM: "system",
};
