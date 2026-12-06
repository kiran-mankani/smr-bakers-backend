import mongoose from "mongoose";
import Review from "../models/Review.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import ApiError from "../utils/ApiError.js";
import { ORDER_STATUS, RECORD_STATUS } from "../constants/index.js";
import { isValidObjectId, parsePagination, buildPagination, qs } from "../utils/helpers.js";

/* Recompute and store the product's rating summary */
export const refreshProductRating = async (productId) => {
  const [agg] = await Review.aggregate([
    { $match: { productId: new mongoose.Types.ObjectId(String(productId)), isVisible: true } },
    { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne(
    { _id: productId },
    { $set: { ratingAverage: agg ? Math.round(agg.avg * 10) / 10 : 0, ratingCount: agg?.count || 0 } }
  );
};

const assertId = (id, label = "id") => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, `Invalid ${label}`);
};

export const listProductReviews = async (productId, query = {}) => {
  assertId(productId, "product id");
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const filter = { productId, isVisible: true };

  const [total, items, distribution] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter)
      .populate("userId", "name profile.profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Review.aggregate([
      { $match: { productId: new mongoose.Types.ObjectId(String(productId)), isVisible: true } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]),
  ]);

  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  distribution.forEach((d) => (stars[d._id] = d.count));

  return { items, distribution: stars, pagination: buildPagination(page, limit, total) };
};

/* Verified purchase only: the customer must have a delivered order with this product */
export const createReview = async (userId, productId, { rating, comment = "" }) => {
  assertId(productId, "product id");
  const product = await Product.findOne({ _id: productId, status: RECORD_STATUS.ACTIVE }).select("_id");
  if (!product) throw new ApiError(404, "Product not found");

  const order = await Order.findOne({
    userId,
    orderStatus: ORDER_STATUS.DELIVERED,
    "items.productId": productId,
  }).sort({ deliveredAt: -1 });
  if (!order) throw new ApiError(403, "You can review products only after they are delivered to you");

  if (await Review.exists({ productId, userId })) {
    throw new ApiError(409, "You have already reviewed this product. Edit your existing review instead.");
  }

  const review = await Review.create({ productId, userId, orderId: order._id, rating, comment });
  await Order.updateOne(
    { _id: order._id, "items.productId": productId },
    { $set: { "items.$.isReviewed": true } }
  );
  await refreshProductRating(productId);
  return review.toObject();
};

export const updateMyReview = async (userId, reviewId, { rating, comment }) => {
  assertId(reviewId, "review id");
  const review = await Review.findOne({ _id: reviewId, userId });
  if (!review) throw new ApiError(404, "Review not found");
  if (rating !== undefined) review.rating = rating;
  if (comment !== undefined) review.comment = comment;
  await review.save();
  await refreshProductRating(review.productId);
  return review.toObject();
};

export const deleteMyReview = async (userId, reviewId) => {
  assertId(reviewId, "review id");
  const review = await Review.findOneAndDelete({ _id: reviewId, userId });
  if (!review) throw new ApiError(404, "Review not found");
  await refreshProductRating(review.productId);
  return { message: "Review deleted" };
};

/* ============ Admin moderation ============ */

export const listAllReviews = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20 });
  const filter = {};
  const productId = qs(query.productId);
  if (productId) {
    assertId(productId, "product id");
    filter.productId = productId;
  }
  if (qs(query.visible) === "false") filter.isVisible = false;
  const rating = Number(qs(query.rating));
  if (rating >= 1 && rating <= 5) filter.rating = rating;

  const [total, items] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter)
      .populate("userId", "name email")
      .populate("productId", "name slug images")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);
  return { items, pagination: buildPagination(page, limit, total) };
};

export const setReviewVisibility = async (reviewId, isVisible) => {
  assertId(reviewId, "review id");
  const review = await Review.findByIdAndUpdate(reviewId, { $set: { isVisible } }, { returnDocument: "after" });
  if (!review) throw new ApiError(404, "Review not found");
  await refreshProductRating(review.productId);
  return review.toObject();
};
