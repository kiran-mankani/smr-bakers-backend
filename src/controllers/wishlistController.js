import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as wishlistService from "../services/wishlistService.js";

const ok = (res, data, message) => res.status(200).json(new ApiResponse(200, data, message));

export const get = asyncHandler(async (req, res) => ok(res, await wishlistService.getWishlist(req.user._id), "Wishlist fetched"));

export const add = asyncHandler(async (req, res) =>
  ok(res, await wishlistService.addToWishlist(req.user._id, req.params.productId), "Added to wishlist")
);

export const remove = asyncHandler(async (req, res) =>
  ok(res, await wishlistService.removeFromWishlist(req.user._id, req.params.productId), "Removed from wishlist")
);
