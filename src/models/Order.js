import mongoose from "mongoose";
import {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
} from "../constants/index.js";

const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    /* Snapshot of the product at purchase time — later edits/deletes
       to the product must not change what the customer bought */
    productName: { type: String, required: true },
    image: { type: String, default: "" },
    sku: { type: String, default: "" },
    unit: { type: String, default: "piece" },
    unitValue: { type: Number, default: 1 },
    quantity: {
      type: Number,
      required: true,
      min: [1, "Quantity must be at least 1"],
      validate: {
        validator: Number.isInteger,
        message: "Quantity must be a whole number",
      },
    },
    price: { type: Number, required: true, min: 0 }, // unit price before discount
    discount: { type: Number, default: 0, min: 0, max: 100 }, // %
    finalPrice: { type: Number, required: true, min: 0 }, // unit price after discount
    subtotal: { type: Number, required: true, min: 0 }, // finalPrice × quantity
    isReviewed: { type: Boolean, default: false },
  },
  { _id: false }
);

const shippingAddressSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    addressLine: { type: String, required: true, trim: true },
    area: { type: String, trim: true, default: "" },
    city: { type: String, required: true, trim: true },
    province: { type: String, trim: true, default: "" },
    postalCode: { type: String, trim: true, default: "" },
    landmark: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "Pakistan" },
    location: {
      lat: { type: Number },
      lng: { type: Number },
    },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    method: {
      type: String,
      enum: Object.values(PAYMENT_METHODS),
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(PAYMENT_STATUS),
      default: PAYMENT_STATUS.PENDING,
      index: true,
    },
    /* Reference we send to the gateway (unique per attempt) */
    gatewayRef: { type: String, default: null },
    /* Gateway's own transaction id, once paid */
    transactionId: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    paidAt: { type: Date },
    /* Online orders not paid by this time are auto-cancelled */
    expiresAt: { type: Date },
    failureReason: { type: String, default: "" },
  },
  { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: "" },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, trim: true },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: "Order must contain at least one item",
      },
    },

    /* Money breakdown (PKR):
       total = subtotal − discount − couponDiscount + deliveryFee */
    subtotal: { type: Number, required: true, min: 0 }, // before product discounts
    discount: { type: Number, required: true, min: 0, default: 0 }, // product discounts
    couponCode: { type: String, default: null },
    couponDiscount: { type: Number, min: 0, default: 0 },
    deliveryFee: { type: Number, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "PKR" },

    shippingAddress: { type: shippingAddressSchema, required: true },
    customerNote: { type: String, trim: true, default: "", maxlength: 300 },

    payment: { type: paymentSchema, required: true },

    orderStatus: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.PENDING,
      index: true,
    },
    statusHistory: { type: [statusHistorySchema], default: [] },

    /* True once items have been put back on the shelf (cancel/return).
       Guards against restoring the same stock twice. */
    stockReleased: { type: Boolean, default: false },

    cancelReason: { type: String, default: "" },
    cancelledBy: { type: String, enum: ["customer", "admin", "system", ""], default: "" },
    cancelledAt: { type: Date },
    deliveredAt: { type: Date },
    estimatedDeliveryAt: { type: Date },
    adminNote: { type: String, default: "", select: false },

    /* PDF receipt stored privately on Cloudinary (download via signed link) */
    receipt: {
      url: { type: String, default: "" },
      publicId: { type: String, default: "" },
      cancelled: { type: Boolean, default: false }, // has the CANCELLED stamp
      generatedAt: { type: Date },
    },
  },
  { timestamps: true }
);

orderSchema.index({ orderNumber: 1 }, { unique: true, sparse: true });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ "payment.gatewayRef": 1 }, { sparse: true });
orderSchema.index({ "payment.status": 1, "payment.expiresAt": 1 });

const Order = mongoose.model("Order", orderSchema);
export default Order;
