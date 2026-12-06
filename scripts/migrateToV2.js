/**
 * One-time data migration from the original schema to the mart schema.
 * Safe to run more than once (every step only touches documents that
 * still have the old shape).
 *
 * Usage: npm run migrate:v2
 *
 * What it does
 *  - Users:    profile.phone → phone, profile.address/city → addresses[0],
 *              invalid language → "en", isActive default
 *  - Products: slug, lowStockThreshold, maxOrderQuantity, soldCount
 *  - Categories: slug
 *  - Orders:   orderNumber, shippingAddress {name,address} → {fullName,addressLine},
 *              payment block (old orders were COD), item finalPrice,
 *              statuses processing→packed, shipped→out_for_delivery,
 *              stockReleased for cancelled orders, statusHistory
 *  - Refresh tokens: old plaintext tokens are deleted (users log in again)
 */
import "../src/config/env.js";
import mongoose from "mongoose";
import { slugify, randomCode, generateOrderNumber } from "../src/utils/helpers.js";

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  console.log("✅ MongoDB connected");

  /* ---------------- Refresh tokens ---------------- */
  const rt = await db.collection("refreshtokens").deleteMany({ tokenHash: { $exists: false } });
  await db.collection("refreshtokens").dropIndex("token_1").catch(() => {});
  console.log(`🔑 Removed ${rt.deletedCount} legacy refresh tokens`);

  /* ---------------- Users ---------------- */
  const users = db.collection("users");
  let userCount = 0;
  for await (const u of users.find({ addresses: { $exists: false } })) {
    const p = u.profile || {};
    const set = {
      phone: u.phone || p.phone || "",
      isActive: u.isActive ?? true,
      addresses: [],
      "profile.language": ["en", "ur"].includes(p.language) ? p.language : "en",
      notificationPreferences: { orderUpdates: true, promotions: true },
    };
    if (p.address && p.city) {
      set.addresses.push({
        _id: new mongoose.Types.ObjectId(),
        label: "Home",
        fullName: u.name,
        phone: p.phone || "00000000000",
        addressLine: p.address,
        area: "",
        city: p.city,
        province: "",
        postalCode: "",
        landmark: "",
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    await users.updateOne(
      { _id: u._id },
      { $set: set, $unset: { "profile.phone": "", "profile.address": "", "profile.city": "", "profile.country": "" } }
    );
    userCount++;
  }
  console.log(`👤 Migrated ${userCount} users`);

  /* ---------------- Categories ---------------- */
  const categories = db.collection("categories");
  let catCount = 0;
  for await (const c of categories.find({ slug: { $exists: false } })) {
    let slug = slugify(c.name) || randomCode(6).toLowerCase();
    if (await categories.findOne({ slug })) slug = `${slug}-${randomCode(4).toLowerCase()}`;
    await categories.updateOne(
      { _id: c._id },
      { $set: { slug, parent: null, sortOrder: 0, isFeatured: false } }
    );
    catCount++;
  }
  console.log(`🗂️  Migrated ${catCount} categories`);

  /* ---------------- Products ---------------- */
  const products = db.collection("products");
  let prodCount = 0;
  for await (const p of products.find({ slug: { $exists: false } })) {
    let slug = slugify(p.name) || randomCode(6).toLowerCase();
    if (await products.findOne({ slug })) slug = `${slug}-${randomCode(4).toLowerCase()}`;
    await products.updateOne(
      { _id: p._id },
      {
        $set: {
          slug,
          unit: "piece",
          unitValue: 1,
          tags: [],
          lowStockThreshold: 5,
          maxOrderQuantity: 20,
          soldCount: 0,
          ratingAverage: 0,
          ratingCount: 0,
          isFeatured: false,
        },
      }
    );
    prodCount++;
  }
  console.log(`📦 Migrated ${prodCount} products`);

  /* ---------------- Orders ---------------- */
  const orders = db.collection("orders");
  const statusMap = { processing: "packed", shipped: "out_for_delivery" };
  let orderCount = 0;
  for await (const o of orders.find({ payment: { $exists: false } })) {
    const status = statusMap[o.orderStatus] || o.orderStatus;
    const sa = o.shippingAddress || {};
    const delivered = status === "delivered";

    const items = (o.items || []).map((it) => ({
      ...it,
      image: it.image || "",
      finalPrice: it.quantity ? +(it.subtotal / it.quantity).toFixed(2) : it.price,
      isReviewed: false,
    }));

    // Recompute soldCount for live orders (old code decremented stock but kept no sales count)
    if (!["cancelled", "returned"].includes(status)) {
      for (const it of items) {
        await products.updateOne({ _id: it.productId }, { $inc: { soldCount: it.quantity } });
      }
    }

    await orders.updateOne(
      { _id: o._id },
      {
        $set: {
          orderNumber: generateOrderNumber(),
          items,
          orderStatus: status,
          shippingAddress: {
            fullName: sa.fullName || sa.name || "Customer",
            phone: sa.phone || "",
            addressLine: sa.addressLine || sa.address || "",
            area: "",
            city: sa.city || "",
            province: "",
            postalCode: "",
            landmark: "",
            country: sa.country || "Pakistan",
          },
          couponCode: null,
          couponDiscount: 0,
          deliveryFee: 0,
          currency: "PKR",
          customerNote: "",
          payment: {
            method: "cod",
            status: delivered ? "paid" : "pending",
            gatewayRef: null,
            transactionId: null,
            attempts: 0,
            ...(delivered && { paidAt: o.updatedAt }),
            failureReason: "",
          },
          statusHistory: [{ status, note: "Migrated from v1", changedBy: null, at: o.updatedAt || o.createdAt }],
          // Old cancel flow never restocked, so there is nothing to give back now
          stockReleased: status === "cancelled",
          cancelReason: "",
          cancelledBy: status === "cancelled" ? "admin" : "",
          ...(delivered && { deliveredAt: o.updatedAt }),
        },
      }
    );
    orderCount++;
  }
  console.log(`🧾 Migrated ${orderCount} orders`);

  /* ---------------- Carts ---------------- */
  await db.collection("carts").updateMany({ couponCode: { $exists: false } }, { $set: { couponCode: null } });

  /* Build any new indexes */
  const models = ["User", "Category", "Product", "Order", "Cart", "RefreshToken"];
  await Promise.all(
    models.map((m) => import(`../src/models/${m}.js`).then((mod) => mod.default.syncIndexes().catch((e) => console.warn(`⚠️  ${m} indexes:`, e.message))))
  );

  console.log("🎉 Migration complete");
  await mongoose.disconnect();
  process.exit(0);
};

run().catch(async (err) => {
  console.error("❌ Migration failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
