import crypto from "crypto";
import mongoose from "mongoose";

/* Round a money amount to 2 decimals (avoids 0.1 + 0.2 style drift) */
export const roundMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/* Escape user input before putting it in a RegExp (prevents ReDoS / injection) */
export const escapeRegex = (s = "") => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const isValidObjectId = (id) =>
  typeof id === "string" && mongoose.Types.ObjectId.isValid(id) && /^[a-f\d]{24}$/i.test(id);

/* Query-string values can be arrays (?a=1&a=2) — always take one string */
export const qs = (value, fallback = "") => {
  if (Array.isArray(value)) value = value[0];
  return typeof value === "string" ? value.trim() : fallback;
};

export const parsePagination = (query = {}, { defaultLimit = 12, maxLimit = 100 } = {}) => {
  const page = Math.max(parseInt(qs(query.page), 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(qs(query.limit), 10) || defaultLimit, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

export const buildPagination = (page, limit, total) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit) || 1,
});

export const slugify = (text = "") =>
  String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/* Short random suffix for slugs / order numbers */
export const randomCode = (length = 6) =>
  crypto
    .randomBytes(length)
    .toString("base64")
    .replace(/[^A-Z0-9]/gi, "")
    .toUpperCase()
    .slice(0, length)
    .padEnd(length, "0");

/* Human-friendly order number, e.g. MRT-251005-7K2QXA */
export const generateOrderNumber = () => {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(
    d.getDate()
  ).padStart(2, "0")}`;
  return `MRT-${ymd}-${randomCode(6)}`;
};

export const sha256 = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

/* Constant-time string comparison for signatures/hashes */
export const safeEqual = (a = "", b = "") => {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

/* Final unit price after a percentage discount */
export const discountedPrice = (price, discountPct = 0) =>
  roundMoney(price - (price * (discountPct || 0)) / 100);
