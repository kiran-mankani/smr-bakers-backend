import Cart from "../models/Cart.js";
import Product from "../models/Product.js";
import ApiError from "../utils/ApiError.js";
import { RECORD_STATUS } from "../constants/index.js";
import { isValidObjectId } from "../utils/helpers.js";
import { priceItems, summarize } from "./pricingService.js";
import { evaluateCoupon } from "./couponService.js";

const MAX_CART_LINES = 100;

const getOrCreateCart = async (userId) =>
  Cart.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, items: [] } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );

const buildCartResponse = async (cart) => {
  const { lines, issues } = await priceItems(cart.items);
  const summary = await summarize(lines, { couponCode: cart.couponCode, userId: cart.userId });
  return {
    _id: cart._id,
    userId: cart.userId,
    items: lines,
    issues, // e.g. out of stock / price changed — show these on the cart page
    canCheckout: issues.length === 0 && lines.length > 0 && summary.itemsTotal >= summary.minOrderAmount,
    ...summary,
  };
};

const loadPurchasableProduct = async (productId) => {
  if (!isValidObjectId(String(productId))) throw new ApiError(400, "Invalid product id");
  const product = await Product.findById(productId);
  if (!product || product.status !== RECORD_STATUS.ACTIVE) throw new ApiError(404, "Product not found");
  return product;
};

const assertQuantity = (product, qty) => {
  if (product.stock <= 0) throw new ApiError(400, `"${product.name}" is out of stock`);
  if (qty > product.stock) throw new ApiError(400, `Only ${product.stock} of "${product.name}" left in stock`);
  if (qty > product.maxOrderQuantity) {
    throw new ApiError(400, `You can order at most ${product.maxOrderQuantity} of "${product.name}"`);
  }
};

export const getCart = async (userId) => buildCartResponse(await getOrCreateCart(userId));

export const addToCart = async (userId, { productId, quantity = 1 }) => {
  const qty = Number(quantity);
  const product = await loadPurchasableProduct(productId);
  const cart = await getOrCreateCart(userId);

  const existing = cart.items.find((i) => String(i.productId) === String(productId));
  const newQty = (existing?.quantity || 0) + qty;
  assertQuantity(product, newQty);

  if (existing) {
    existing.quantity = newQty;
  } else {
    if (cart.items.length >= MAX_CART_LINES) throw new ApiError(400, "Your cart is full");
    cart.items.push({ productId, quantity: qty });
  }

  await cart.save();
  return buildCartResponse(cart);
};

export const updateCartItem = async (userId, productId, quantity) => {
  const qty = Number(quantity);
  const product = await loadPurchasableProduct(productId);
  const cart = await getOrCreateCart(userId);

  const item = cart.items.find((i) => String(i.productId) === String(productId));
  if (!item) throw new ApiError(404, "Item not in cart");

  assertQuantity(product, qty);
  item.quantity = qty;
  await cart.save();
  return buildCartResponse(cart);
};

export const removeCartItem = async (userId, productId) => {
  const cart = await getOrCreateCart(userId);
  cart.items = cart.items.filter((i) => String(i.productId) !== String(productId));
  await cart.save();
  return buildCartResponse(cart);
};

export const clearCart = async (userId) => {
  const cart = await getOrCreateCart(userId);
  cart.items = [];
  cart.couponCode = null;
  await cart.save();
  return buildCartResponse(cart);
};

/* Merge a guest cart (kept in localStorage before login) into the account */
export const mergeCart = async (userId, items = []) => {
  const cart = await getOrCreateCart(userId);
  const ids = items.map((i) => i.productId).filter((id) => isValidObjectId(String(id)));
  const products = await Product.find({ _id: { $in: ids }, status: RECORD_STATUS.ACTIVE });
  const byId = new Map(products.map((p) => [String(p._id), p]));

  for (const { productId, quantity } of items) {
    const p = byId.get(String(productId));
    if (!p || p.stock <= 0) continue;
    const existing = cart.items.find((i) => String(i.productId) === String(productId));
    const wanted = (existing?.quantity || 0) + Number(quantity || 1);
    const capped = Math.min(wanted, p.stock, p.maxOrderQuantity);
    if (existing) existing.quantity = capped;
    else if (cart.items.length < MAX_CART_LINES) cart.items.push({ productId, quantity: capped });
  }

  await cart.save();
  return buildCartResponse(cart);
};

export const applyCoupon = async (userId, code) => {
  const cart = await getOrCreateCart(userId);
  const { lines } = await priceItems(cart.items);
  const itemsTotal = lines.filter((l) => l.available).reduce((s, l) => s + l.lineTotal, 0);
  if (itemsTotal <= 0) throw new ApiError(400, "Your cart is empty");

  const { coupon } = await evaluateCoupon(code, userId, itemsTotal); // throws with reason
  cart.couponCode = coupon.code;
  await cart.save();
  return buildCartResponse(cart);
};

export const removeCoupon = async (userId) => {
  const cart = await getOrCreateCart(userId);
  cart.couponCode = null;
  await cart.save();
  return buildCartResponse(cart);
};
