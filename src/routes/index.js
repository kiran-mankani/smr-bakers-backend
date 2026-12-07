import { Router } from "express";
import mongoose from "mongoose";
import env from "../config/env.js";
import { getAvailablePaymentMethods } from "../services/paymentService.js";
import authRoutes from "./authRoutes.js";
import userRoutes from "./userRoutes.js";
import adminRoutes from "./adminRoutes.js";
import categoryRoutes from "./categoryRoutes.js";
import productRoutes from "./productRoutes.js";
import cartRoutes from "./cartRoutes.js";
import orderRoutes from "./orderRoutes.js";
import paymentRoutes from "./paymentRoutes.js";
import wishlistRoutes from "./wishlistRoutes.js";
import notificationRoutes from "./notificationRoutes.js";

const router = Router();

router.get("/health", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    success: dbUp,
    message: dbUp ? "API is running" : "Database unavailable",
    timestamp: new Date().toISOString(),
  });
});

/* Public store settings the frontend needs for cart/checkout UI */
router.get("/config", (req, res) => {
  res.json({
    success: true,
    data: {
      storeName: env.STORE_NAME,
      currency: env.CURRENCY,
      deliveryFee: env.DELIVERY_FEE,
      freeDeliveryThreshold: env.FREE_DELIVERY_THRESHOLD,
      minOrderAmount: env.MIN_ORDER_AMOUNT,
      codMaxOrderAmount: env.COD_MAX_ORDER_AMOUNT,
      paymentTimeoutMinutes: env.PAYMENT_TIMEOUT_MINUTES,
      deliveryCities: env.DELIVERY_CITIES,
      paymentMethods: getAvailablePaymentMethods(),
    },
  });
});

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/admin", adminRoutes);
router.use("/categories", categoryRoutes);
router.use("/products", productRoutes);
router.use("/cart", cartRoutes);
router.use("/orders", orderRoutes);
router.use("/payments", paymentRoutes);
router.use("/wishlist", wishlistRoutes);
router.use("/notifications", notificationRoutes);

export default router;
