import mongoose from "mongoose";
import { COUPON_TYPES } from "../constants/index.js";

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, "Coupon code is required"],
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 20,
    },
    description: { type: String, trim: true, default: "", maxlength: 200 },
    type: {
      type: String,
      enum: Object.values(COUPON_TYPES),
      required: true,
    },
    /* % for percentage, PKR for fixed */
    value: { type: Number, required: true, min: 0 },
    /* Cap for percentage coupons (e.g. 10% up to Rs. 500) */
    maxDiscount: { type: Number, min: 0, default: null },
    minOrderAmount: { type: Number, min: 0, default: 0 },

    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },

    usageLimit: { type: Number, min: 1, default: null }, // null = unlimited
    perUserLimit: { type: Number, min: 1, default: 1 },
    usedCount: { type: Number, min: 0, default: 0 },

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

couponSchema.index({ code: 1 }, { unique: true });

const Coupon = mongoose.model("Coupon", couponSchema);
export default Coupon;
