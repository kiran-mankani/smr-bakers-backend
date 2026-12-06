import Product from "../models/Product.js";
import env from "../config/env.js";
import { RECORD_STATUS } from "../constants/index.js";
import { roundMoney, discountedPrice } from "../utils/helpers.js";
import { evaluateCoupon } from "./couponService.js";

/* =====================================================================
   One pricing engine for both the cart page and checkout, so the total
   the customer sees is exactly the total they are charged.
   Prices always come from the DB — never from the client.
   ===================================================================== */

export const calculateDeliveryFee = (itemsTotal) =>
  itemsTotal >= env.FREE_DELIVERY_THRESHOLD ? 0 : env.DELIVERY_FEE;

/**
 * @param cartItems [{ productId, quantity }]
 * @returns { lines, issues, productsById }
 *   lines  — priced, purchasable lines
 *   issues — problems the customer must fix before checkout
 */
export const priceItems = async (cartItems) => {
  const ids = cartItems.map((i) => i.productId);
  const products = await Product.find({ _id: { $in: ids } }).populate("categoryId", "name slug");
  const productsById = new Map(products.map((p) => [String(p._id), p]));

  const lines = [];
  const issues = [];

  for (const it of cartItems) {
    const p = productsById.get(String(it.productId));
    if (!p) {
      issues.push({ productId: it.productId, code: "REMOVED", message: "This product is no longer available" });
      continue;
    }

    let problem = null;
    if (p.status !== RECORD_STATUS.ACTIVE) problem = { code: "UNAVAILABLE", message: `${p.name} is unavailable` };
    else if (p.stock <= 0) problem = { code: "OUT_OF_STOCK", message: `${p.name} is out of stock` };
    else if (it.quantity > p.stock) problem = { code: "INSUFFICIENT_STOCK", message: `Only ${p.stock} of ${p.name} left` };
    else if (it.quantity > p.maxOrderQuantity)
      problem = { code: "MAX_QTY", message: `You can order at most ${p.maxOrderQuantity} of ${p.name}` };

    const finalPrice = discountedPrice(p.price, p.discount);
    const line = {
      productId: p._id,
      name: p.name,
      slug: p.slug,
      sku: p.sku || "",
      image: p.images?.[0] || "",
      unit: p.unit,
      unitValue: p.unitValue,
      price: p.price,
      discount: p.discount || 0,
      finalPrice,
      quantity: it.quantity,
      lineTotal: roundMoney(finalPrice * it.quantity),
      stock: p.stock,
      maxOrderQuantity: p.maxOrderQuantity,
      categoryId: p.categoryId,
      available: !problem,
    };

    if (problem) issues.push({ productId: p._id, ...problem });
    lines.push(line);
  }

  return { lines, issues, productsById };
};

/**
 * Totals for a set of priced lines (only `available` lines count).
 * Coupon errors don't throw here — they are reported in `couponError`
 * so the cart page can still render.
 */
export const summarize = async (lines, { couponCode, userId, strictCoupon = false } = {}) => {
  const payable = lines.filter((l) => l.available);

  const subtotal = roundMoney(payable.reduce((s, l) => s + l.price * l.quantity, 0));
  const itemsTotal = roundMoney(payable.reduce((s, l) => s + l.lineTotal, 0));
  const discount = roundMoney(subtotal - itemsTotal);

  let couponDiscount = 0;
  let coupon = null;
  let couponError = null;
  if (couponCode && itemsTotal > 0) {
    try {
      const res = await evaluateCoupon(couponCode, userId, itemsTotal);
      couponDiscount = res.discount;
      coupon = res.coupon;
    } catch (err) {
      if (strictCoupon) throw err;
      couponError = err.message;
    }
  }

  const deliveryFee = itemsTotal > 0 ? calculateDeliveryFee(itemsTotal) : 0;
  const total = roundMoney(Math.max(itemsTotal - couponDiscount, 0) + deliveryFee);

  return {
    subtotal,
    discount,
    itemsTotal,
    couponCode: coupon ? coupon.code : couponCode || null,
    couponDiscount,
    couponError,
    deliveryFee,
    freeDeliveryThreshold: env.FREE_DELIVERY_THRESHOLD,
    amountForFreeDelivery: deliveryFee > 0 ? roundMoney(env.FREE_DELIVERY_THRESHOLD - itemsTotal) : 0,
    minOrderAmount: env.MIN_ORDER_AMOUNT,
    total,
    count: payable.reduce((s, l) => s + l.quantity, 0),
  };
};
