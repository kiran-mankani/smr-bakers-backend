import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import ApiError from "../utils/ApiError.js";
import { RECORD_STATUS } from "../constants/index.js";
import { isValidObjectId } from "../utils/helpers.js";

const getOrCreate = (userId) =>
  Wishlist.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId, products: [] } },
    { upsert: true, returnDocument: "after" }
  );

const build = async (wishlist) => {
  const products = await Product.find({ _id: { $in: wishlist.products }, status: RECORD_STATUS.ACTIVE })
    .populate("categoryId", "name slug");
  return { items: products.map((p) => p.toObject()), count: products.length };
};

export const getWishlist = async (userId) => build(await getOrCreate(userId));

export const addToWishlist = async (userId, productId) => {
  if (!isValidObjectId(String(productId))) throw new ApiError(400, "Invalid product id");
  if (!(await Product.exists({ _id: productId, status: RECORD_STATUS.ACTIVE }))) {
    throw new ApiError(404, "Product not found");
  }
  await getOrCreate(userId);
  const wishlist = await Wishlist.findOneAndUpdate(
    { userId },
    { $addToSet: { products: productId } },
    { returnDocument: "after", runValidators: true }
  );
  return build(wishlist);
};

export const removeFromWishlist = async (userId, productId) => {
  if (!isValidObjectId(String(productId))) throw new ApiError(400, "Invalid product id");
  const wishlist = await Wishlist.findOneAndUpdate(
    { userId },
    { $pull: { products: productId } },
    { returnDocument: "after", upsert: true }
  );
  return build(wishlist);
};
