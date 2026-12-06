import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import * as productService from "../services/productService.js";
import * as reviewService from "../services/reviewService.js";

const ok = (res, data, message, status = 200) => res.status(status).json(new ApiResponse(status, data, message));

/* Public (admins get extra fields / inactive items via optionalAuth) */
export const getProducts = asyncHandler(async (req, res) =>
  ok(res, await productService.listProducts(req.query, req.user), "Products fetched")
);
export const getProduct = asyncHandler(async (req, res) =>
  ok(res, await productService.getProduct(req.params.id, req.user), "Product fetched")
);
export const getRelated = asyncHandler(async (req, res) =>
  ok(res, await productService.getRelatedProducts(req.params.id, req.query.limit), "Related products fetched")
);
export const getBrands = asyncHandler(async (req, res) => ok(res, await productService.listBrands(), "Brands fetched"));

/* Admin */
export const create = asyncHandler(async (req, res) =>
  ok(res, await productService.createProduct(req.body, req.user._id), "Product created", 201)
);
export const update = asyncHandler(async (req, res) =>
  ok(res, await productService.updateProduct(req.params.id, req.body, req.user._id), "Product updated")
);
export const remove = asyncHandler(async (req, res) => {
  const data = await productService.deleteProduct(req.params.id);
  ok(res, data, data.message);
});

/**
 * POST /api/v1/products/upload
 * Admin only. multipart/form-data with up to 5 files under "images".
 */
export const uploadImages = asyncHandler(async (req, res) => {
  if (!req.files || req.files.length === 0) throw new ApiError(400, "No images uploaded");
  ok(res, { urls: req.files.map((f) => f.path) }, "Images uploaded");
});

/* Reviews */
export const getReviews = asyncHandler(async (req, res) =>
  ok(res, await reviewService.listProductReviews(req.params.id, req.query), "Reviews fetched")
);
export const addReview = asyncHandler(async (req, res) =>
  ok(res, await reviewService.createReview(req.user._id, req.params.id, req.body), "Review added", 201)
);
export const updateReview = asyncHandler(async (req, res) =>
  ok(res, await reviewService.updateMyReview(req.user._id, req.params.reviewId, req.body), "Review updated")
);
export const deleteReview = asyncHandler(async (req, res) =>
  ok(res, await reviewService.deleteMyReview(req.user._id, req.params.reviewId), "Review deleted")
);
