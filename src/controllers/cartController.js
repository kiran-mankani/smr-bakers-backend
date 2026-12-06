import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as cartService from "../services/cartService.js";

const ok = (res, data, message) => res.status(200).json(new ApiResponse(200, data, message));

export const getMyCart = asyncHandler(async (req, res) => ok(res, await cartService.getCart(req.user._id), "Cart fetched"));

export const add = asyncHandler(async (req, res) => ok(res, await cartService.addToCart(req.user._id, req.body), "Added to cart"));

export const updateItem = asyncHandler(async (req, res) =>
  ok(res, await cartService.updateCartItem(req.user._id, req.params.productId, req.body.quantity), "Cart updated")
);

export const removeItem = asyncHandler(async (req, res) =>
  ok(res, await cartService.removeCartItem(req.user._id, req.params.productId), "Item removed")
);

export const clear = asyncHandler(async (req, res) => ok(res, await cartService.clearCart(req.user._id), "Cart cleared"));

export const merge = asyncHandler(async (req, res) =>
  ok(res, await cartService.mergeCart(req.user._id, req.body.items), "Cart merged")
);

export const applyCoupon = asyncHandler(async (req, res) =>
  ok(res, await cartService.applyCoupon(req.user._id, req.body.code), "Coupon applied")
);

export const removeCoupon = asyncHandler(async (req, res) =>
  ok(res, await cartService.removeCoupon(req.user._id), "Coupon removed")
);
