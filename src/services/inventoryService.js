import Product from "../models/Product.js";
import Order from "../models/Order.js";
import InventoryLog from "../models/InventoryLog.js";
import ApiError from "../utils/ApiError.js";
import { RECORD_STATUS } from "../constants/index.js";
import { notifyLowStock } from "./orderNotifications.js";
import { parsePagination, buildPagination, isValidObjectId } from "../utils/helpers.js";

/* =====================================================================
   Reserve stock for an order.

   Each decrement is a single conditional update:
       { _id, stock: { $gte: qty } }  →  $inc stock: -qty
   so two customers can never both buy the last unit (no read-then-write
   race). If any line fails, already-reserved lines are rolled back.
   Works on standalone MongoDB as well as replica sets/Atlas.
   ===================================================================== */
export const reserveStock = async (items, { orderId = null } = {}) => {
  const reserved = [];

  for (const it of items) {
    const updated = await Product.findOneAndUpdate(
      { _id: it.productId, status: RECORD_STATUS.ACTIVE, stock: { $gte: it.quantity } },
      { $inc: { stock: -it.quantity, soldCount: it.quantity } },
      { returnDocument: "after", projection: "name stock lowStockThreshold" }
    );

    if (!updated) {
      await releaseItems(reserved);
      const p = await Product.findById(it.productId).select("name stock status").lean();
      if (!p || p.status !== RECORD_STATUS.ACTIVE) {
        throw new ApiError(409, `${it.productName || "A product"} is no longer available`);
      }
      throw new ApiError(
        409,
        p.stock > 0 ? `Only ${p.stock} of "${p.name}" left in stock` : `"${p.name}" is out of stock`
      );
    }
    // Explicit fields — `it` may be a Mongoose subdocument, which can't be spread
    reserved.push({ productId: it.productId, quantity: it.quantity, after: updated });
  }

  await InventoryLog.insertMany(
    reserved.map((r) => ({
      productId: r.productId,
      change: -r.quantity,
      stockAfter: r.after.stock,
      reason: "order",
      orderId,
    }))
  ).catch((e) => console.error("⚠️  InventoryLog write failed:", e.message));

  const low = reserved.map((r) => r.after).filter((p) => p.stock <= (p.lowStockThreshold ?? 5));
  if (low.length) notifyLowStock(low);

  return reserved;
};

/* Undo a reservation (used for rollback; no log, no order flag) */
const releaseItems = (items) =>
  Promise.all(
    items.map((it) =>
      Product.updateOne({ _id: it.productId }, { $inc: { stock: it.quantity, soldCount: -it.quantity } })
    )
  );

/* =====================================================================
   Put an order's items back on the shelf (cancel / return / payment
   timeout). The `stockReleased: false` condition is flipped atomically
   first, so concurrent cancel + timeout can never double-restock.
   ===================================================================== */
export const releaseOrderStock = async (orderId, reason = "order_cancelled", performedBy = null) => {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, stockReleased: false },
    { $set: { stockReleased: true } },
    { returnDocument: "after" }
  );
  if (!order) return false; // already released

  const logs = [];
  for (const it of order.items) {
    const p = await Product.findOneAndUpdate(
      { _id: it.productId },
      { $inc: { stock: it.quantity, soldCount: -it.quantity } },
      { returnDocument: "after", projection: "stock" }
    );
    if (p) {
      logs.push({
        productId: it.productId,
        change: it.quantity,
        stockAfter: p.stock,
        reason,
        orderId: order._id,
        performedBy,
      });
    }
  }
  if (logs.length) await InventoryLog.insertMany(logs).catch(() => {});
  return true;
};

/* =====================================================================
   Admin inventory tools
   ===================================================================== */
export const adjustStock = async (productId, { change, reason = "adjustment", note = "" }, adminId) => {
  if (!isValidObjectId(productId)) throw new ApiError(400, "Invalid product id");
  const delta = Number(change);
  if (!Number.isInteger(delta) || delta === 0) throw new ApiError(400, "change must be a non-zero whole number");

  const filter = { _id: productId };
  if (delta < 0) filter.stock = { $gte: -delta }; // never below zero

  const product = await Product.findOneAndUpdate(
    filter,
    { $inc: { stock: delta } },
    { returnDocument: "after" }
  );
  if (!product) {
    const exists = await Product.exists({ _id: productId });
    throw new ApiError(exists ? 400 : 404, exists ? "Stock cannot go below zero" : "Product not found");
  }

  await InventoryLog.create({
    productId,
    change: delta,
    stockAfter: product.stock,
    reason,
    note,
    performedBy: adminId,
  });

  return product.toObject();
};

export const listLowStock = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20 });
  const filter = { $expr: { $lte: ["$stock", "$lowStockThreshold"] } };
  const [total, items] = await Promise.all([
    Product.countDocuments(filter),
    Product.find(filter)
      .select("name sku stock lowStockThreshold images status categoryId")
      .populate("categoryId", "name")
      .sort({ stock: 1 })
      .skip(skip)
      .limit(limit),
  ]);
  return { items: items.map((p) => p.toObject()), pagination: buildPagination(page, limit, total) };
};

export const listInventoryLogs = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 30 });
  const filter = {};
  if (query.productId) {
    if (!isValidObjectId(String(query.productId))) throw new ApiError(400, "Invalid product id");
    filter.productId = String(query.productId);
  }
  const [total, items] = await Promise.all([
    InventoryLog.countDocuments(filter),
    InventoryLog.find(filter)
      .populate("productId", "name sku")
      .populate("performedBy", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
};
