import mongoose from "mongoose";

const cartItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: [1, "Quantity must be at least 1"],
      validate: {
        validator: Number.isInteger,
        message: "Quantity must be a whole number",
      },
    },
  },
  { _id: false }
);

const cartSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    items: {
      type: [cartItemSchema],
      default: [],
    },
    /* Coupon the customer applied in the cart — re-validated at checkout */
    couponCode: { type: String, uppercase: true, trim: true, default: null },
  },
  /* optimisticConcurrency: a save fails with VersionError if another request changed the cart
     since it was read, so concurrent adds can't both push the same product */
  { timestamps: true, optimisticConcurrency: true }
);

const Cart = mongoose.model("Cart", cartSchema);
export default Cart;
