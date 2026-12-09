import Cart from "../models/Cart.js";
import Product from "../models/Product.js";
import ApiError from "../utils/ApiError.js";
import { RECORD_STATUS } from "../constants/index.js";
import { isValidObjectId } from "../utils/helpers.js";
import { priceItems, summarize } from "./pricingService.js";
import { evaluateCoupon } from "./couponService.js";

const MAX_CART_LINES = 100;

/* Collapse duplicate lines for the same product (left behind by older concurrent adds) */
const dedupeItems = (cart) => {
  const byId = new Map();
  for (const item of cart.items) {
    const key = String(item.productId);
    const prev = byId.get(key);
    if (prev) prev.quantity += item.quantity;
    else byId.set(key, { productId: item.productId, quantity: item.quantity });
  }
  if (byId.size === cart.items.length) return false;
  cart.items = [...byId.values()];
  return true;
};

const getOrCreateCart = async (userId) => {
  const cart = await Cart.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, items: [] } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  if (dedupeItems(cart)) await cart.save();
  return cart;
};

/* Run a read-modify-save on the cart, retrying if a concurrent request saved first */
const withCartRetry = async (userId, mutate, attempts = 5) => {
  for (let i = 0; ; i++) {
    try {
      const cart = await getOrCreateCart(userId);
      await mutate(cart);
      await cart.save();
      return cart;
    } catch (err) {
      if (err?.name !== "VersionError" || i >= attempts - 1) throw err;
    }
  }
};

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

export const getCart = async (userId) => buildCartResponse(await withCartRetry(userId, () => {}));

export const addToCart = async (userId, { productId, quantity = 1 }) => {
  const qty = Number(quantity);
  const product = await loadPurchasableProduct(productId);

  const cart = await withCartRetry(userId, (cart) => {
    const existing = cart.items.find((i) => String(i.productId) === String(productId));
    const newQty = (existing?.quantity || 0) + qty;
    assertQuantity(product, newQty);

    if (existing) {
      existing.quantity = newQty;
    } else {
      if (cart.items.length >= MAX_CART_LINES) throw new ApiError(400, "Your cart is full");
      cart.items.push({ productId, quantity: qty });
    }
  });
  return buildCartResponse(cart);
};

export const updateCartItem = async (userId, productId, quantity) => {
  const qty = Number(quantity);
  const product = await loadPurchasableProduct(productId);

  const cart = await withCartRetry(userId, (cart) => {
    const item = cart.items.find((i) => String(i.productId) === String(productId));
    if (!item) throw new ApiError(404, "Item not in cart");
    assertQuantity(product, qty);
    item.quantity = qty;
  });
  return buildCartResponse(cart);
};

export const removeCartItem = async (userId, productId) => {
  const cart = await withCartRetry(userId, (cart) => {
    cart.items = cart.items.filter((i) => String(i.productId) !== String(productId));
  });
  return buildCartResponse(cart);
};

export const clearCart = async (userId) => {
  const cart = await withCartRetry(userId, (cart) => {
    cart.items = [];
    cart.couponCode = null;
  });
  return buildCartResponse(cart);
};

/* Merge a guest cart (kept in localStorage before login) into the account */
export const mergeCart = async (userId, items = []) => {
  const ids = items.map((i) => i.productId).filter((id) => isValidObjectId(String(id)));
  const products = await Product.find({ _id: { $in: ids }, status: RECORD_STATUS.ACTIVE });
  const byId = new Map(products.map((p) => [String(p._id), p]));

  const cart = await withCartRetry(userId, (cart) => {
    for (const { productId, quantity } of items) {
      const p = byId.get(String(productId));
      if (!p || p.stock <= 0) continue;
      const existing = cart.items.find((i) => String(i.productId) === String(productId));
      const wanted = (existing?.quantity || 0) + Number(quantity || 1);
      const capped = Math.min(wanted, p.stock, p.maxOrderQuantity);
      if (existing) existing.quantity = capped;
      else if (cart.items.length < MAX_CART_LINES) cart.items.push({ productId: p._id, quantity: capped });
    }
  });
  return buildCartResponse(cart);
};

export const applyCoupon = async (userId, code) => {
  const cart = await withCartRetry(userId, async (cart) => {
    const { lines } = await priceItems(cart.items);
    const itemsTotal = lines.filter((l) => l.available).reduce((s, l) => s + l.lineTotal, 0);
    if (itemsTotal <= 0) throw new ApiError(400, "Your cart is empty");

    const { coupon } = await evaluateCoupon(code, userId, itemsTotal); // throws with reason
    cart.couponCode = coupon.code;
  });
  return buildCartResponse(cart);
};

export const removeCoupon = async (userId) => {
  const cart = await withCartRetry(userId, (cart) => {
    cart.couponCode = null;
  });
  return buildCartResponse(cart);
};
