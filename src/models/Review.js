import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    /* Only customers who received the product can review it */
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: { validator: Number.isInteger, message: "Rating must be 1–5" },
    },
    comment: { type: String, trim: true, default: "", maxlength: 1000 },
    /* Admin can hide abusive reviews without deleting them */
    isVisible: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// One review per customer per product
reviewSchema.index({ productId: 1, userId: 1 }, { unique: true });
reviewSchema.index({ productId: 1, isVisible: 1, createdAt: -1 });

const Review = mongoose.model("Review", reviewSchema);
export default Review;
