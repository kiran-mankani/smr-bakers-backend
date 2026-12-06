import Coupon from "../models/Coupon.js";
import Order from "../models/Order.js";
import ApiError from "../utils/ApiError.js";
import { COUPON_TYPES, ORDER_STATUS } from "../constants/index.js";
import {
  roundMoney,
  escapeRegex,
  qs,
  parsePagination,
  buildPagination,
  isValidObjectId,
} from "../utils/helpers.js";

/* =====================================================================
   Validate a coupon for a user + basket amount and return the discount.
   Throws ApiError(400) with a customer-friendly reason when not usable.
   ===================================================================== */
export const evaluateCoupon = async (code, userId, itemsTotal) => {
  const normalized = String(code || "").trim().toUpperCase();
  const coupon = await Coupon.findOne({ code: normalized });
  const now = new Date();

  if (!coupon || !coupon.isActive) throw new ApiError(400, "Invalid coupon code");
  if (coupon.startsAt && coupon.startsAt > now) throw new ApiError(400, "This coupon is not active yet");
  if (coupon.expiresAt < now) throw new ApiError(400, "This coupon has expired");
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw new ApiError(400, "This coupon has reached its usage limit");
  }
  if (itemsTotal < coupon.minOrderAmount) {
    throw new ApiError(400, `Add items worth Rs. ${roundMoney(coupon.minOrderAmount - itemsTotal)} more to use this coupon`);
  }

  const usedByUser = await Order.countDocuments({
    userId,
    couponCode: coupon.code,
    orderStatus: { $ne: ORDER_STATUS.CANCELLED },
  });
  if (usedByUser >= coupon.perUserLimit) throw new ApiError(400, "You have already used this coupon");

  let discount =
    coupon.type === COUPON_TYPES.PERCENTAGE ? (itemsTotal * coupon.value) / 100 : coupon.value;
  if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined) {
    discount = Math.min(discount, coupon.maxDiscount);
  }
  discount = roundMoney(Math.min(discount, itemsTotal));

  return { coupon, discount };
};

/* Atomically consume one use — fails if the global limit was hit by a
   concurrent checkout between evaluate and place. */
export const consumeCoupon = async (code) => {
  const updated = await Coupon.findOneAndUpdate(
    {
      code,
      $or: [{ usageLimit: null }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }],
    },
    { $inc: { usedCount: 1 } },
    { returnDocument: "after" }
  );
  if (!updated) throw new ApiError(400, "This coupon has reached its usage limit");
};

export const releaseCoupon = async (code) => {
  if (!code) return;
  await Coupon.updateOne({ code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
};

/* ============================ Admin CRUD ============================ */

const pickCouponFields = (p) => {
  const out = {};
  for (const k of [
    "code",
    "description",
    "type",
    "value",
    "maxDiscount",
    "minOrderAmount",
    "startsAt",
    "expiresAt",
    "usageLimit",
    "perUserLimit",
    "isActive",
  ]) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  if (out.code) out.code = String(out.code).trim().toUpperCase();
  return out;
};

const assertCouponSane = (c) => {
  if (c.type === COUPON_TYPES.PERCENTAGE && c.value > 100) {
    throw new ApiError(400, "Percentage coupon value cannot exceed 100");
  }
  if (c.startsAt && c.expiresAt && new Date(c.startsAt) >= new Date(c.expiresAt)) {
    throw new ApiError(400, "expiresAt must be after startsAt");
  }
};

export const createCoupon = async (payload) => {
  const data = pickCouponFields(payload);
  assertCouponSane(data);
  if (await Coupon.exists({ code: data.code })) throw new ApiError(409, "Coupon code already exists");
  return (await Coupon.create(data)).toObject();
};

export const updateCoupon = async (id, payload) => {
  if (!isValidObjectId(id)) throw new ApiError(400, "Invalid coupon id");
  const coupon = await Coupon.findById(id);
  if (!coupon) throw new ApiError(404, "Coupon not found");

  const data = pickCouponFields(payload);
  if (data.code && data.code !== coupon.code && (await Coupon.exists({ code: data.code }))) {
    throw new ApiError(409, "Coupon code already exists");
  }
  coupon.set(data);
  assertCouponSane(coupon);
  await coupon.save();
  return coupon.toObject();
};

export const deleteCoupon = async (id) => {
  if (!isValidObjectId(id)) throw new ApiError(400, "Invalid coupon id");
  const coupon = await Coupon.findById(id);
  if (!coupon) throw new ApiError(404, "Coupon not found");
  // Used coupons are deactivated, not deleted, so order history stays meaningful
  if (coupon.usedCount > 0) {
    coupon.isActive = false;
    await coupon.save();
    return { message: "Coupon has been used — deactivated instead of deleted" };
  }
  await coupon.deleteOne();
  return { message: "Coupon deleted" };
};

export const listCoupons = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20 });
  const filter = {};
  const search = qs(query.search);
  if (search) filter.code = { $regex: escapeRegex(search), $options: "i" };
  if (qs(query.active) === "true") filter.isActive = true;
  if (qs(query.active) === "false") filter.isActive = false;

  const [total, items] = await Promise.all([
    Coupon.countDocuments(filter),
    Coupon.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
};

export const getCoupon = async (id) => {
  if (!isValidObjectId(id)) throw new ApiError(400, "Invalid coupon id");
  const coupon = await Coupon.findById(id).lean();
  if (!coupon) throw new ApiError(404, "Coupon not found");
  return coupon;
};
