import mongoose from "mongoose";

/* Every stock movement is recorded so the mart can reconcile
   physical stock with the system (shrinkage, damages, restocks). */
const inventoryLogSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    /* +ve = stock in, −ve = stock out */
    change: { type: Number, required: true },
    stockAfter: { type: Number, required: true },
    reason: {
      type: String,
      enum: ["order", "order_cancelled", "order_returned", "restock", "adjustment", "damage", "initial"],
      required: true,
    },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    note: { type: String, default: "", maxlength: 200 },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

inventoryLogSchema.index({ createdAt: -1 });

const InventoryLog = mongoose.model("InventoryLog", inventoryLogSchema);
export default InventoryLog;
