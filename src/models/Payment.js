import mongoose from "mongoose";
import { PAYMENT_METHODS } from "../constants/index.js";

/* =====================================================================
   Audit log of every payment attempt / gateway callback.
   The Order holds the current payment state; this collection holds
   the history so disputes ("I paid but order shows unpaid") can be
   investigated.
   ===================================================================== */
const paymentSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    method: {
      type: String,
      enum: Object.values(PAYMENT_METHODS),
      required: true,
    },
    gatewayRef: { type: String, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "PKR" },
    status: {
      type: String,
      enum: ["initiated", "success", "failed", "expired"],
      default: "initiated",
    },
    transactionId: { type: String, default: null },
    responseCode: { type: String, default: "" },
    responseMessage: { type: String, default: "" },
    /* Raw gateway payload (secrets/hashes stripped) */
    rawResponse: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

const Payment = mongoose.model("Payment", paymentSchema);
export default Payment;
