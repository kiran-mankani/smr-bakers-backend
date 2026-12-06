import Product from "../models/Product.js";
import Category from "../models/Category.js";
import Review from "../models/Review.js";
import InventoryLog from "../models/InventoryLog.js";
import ApiError from "../utils/ApiError.js";
import { deleteImagesFromCloudinary } from "../utils/cloudinaryUpload.js";
import { adjustStock } from "./inventoryService.js";
import { RECORD_STATUS, USER_ROLES } from "../constants/index.js";
import {
  escapeRegex,
  isValidObjectId,
  parsePagination,
  buildPagination,
  qs,
} from "../utils/helpers.js";

const isAdmin = (user) => user?.role === USER_ROLES.ADMIN;

/* Fields an admin may set (anything else in the body is ignored) */
const WRITABLE_FIELDS = [
  "name",
  "description",
  "sku",
  "barcode",
  "price",
  "costPrice",
  "discount",
  "unit",
  "unitValue",
  "categoryId",
  "brand",
  "tags",
  "lowStockThreshold",
  "maxOrderQuantity",
  "images",
  "isFeatured",
  "status",
];

const pick = (payload) => {
  const data = Object.fromEntries(WRITABLE_FIELDS.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k]]));
  // Empty SKU means "no SKU" — must be unset, or the unique index sees duplicate ""
  if (data.sku === "" || data.sku === null) data.sku = undefined;
  return data;
};

const assertCategory = async (categoryId) => {
  if (!isValidObjectId(String(categoryId))) throw new ApiError(400, "Invalid category id");
  if (!(await Category.exists({ _id: categoryId }))) throw new ApiError(400, "Category not found");
};

/* ============ ADMIN ============ */

export const createProduct = async (payload, adminId) => {
  await assertCategory(payload.categoryId);
  const data = pick(payload);
  if (data.sku && (await Product.exists({ sku: String(data.sku).toUpperCase() }))) {
    throw new ApiError(409, "SKU already exists");
  }

  const product = await Product.create({ ...data, stock: payload.stock });

  if (product.stock > 0) {
    await InventoryLog.create({
      productId: product._id,
      change: product.stock,
      stockAfter: product.stock,
      reason: "initial",
      performedBy: adminId,
    }).catch(() => {});
  }

  return product.toObject();
};

/**
 * `stock` is never written directly: a changed value is applied as a
 * logged inventory adjustment (atomic $inc), so it can't silently
 * clobber sales that happened while the admin had the form open.
 * Prefer PATCH /admin/inventory/:productId/adjust for stock changes.
 */
export const updateProduct = async (id, payload, adminId) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid product id");
  const product = await Product.findById(id).select("+costPrice");
  if (!product) throw new ApiError(404, "Product not found");

  if (payload.categoryId) await assertCategory(payload.categoryId);

  const data = pick(payload);
  if (data.sku && String(data.sku).toUpperCase() !== product.sku) {
    if (await Product.exists({ sku: String(data.sku).toUpperCase(), _id: { $ne: id } })) {
      throw new ApiError(409, "SKU already exists");
    }
  }

  let removedImages = [];
  if (data.images !== undefined) {
    removedImages = product.images.filter((url) => !data.images.includes(url));
  }

  product.set(data);
  await product.save();

  const newStock = payload.stock !== undefined ? Number(payload.stock) : undefined;
  if (newStock !== undefined && newStock !== product.stock) {
    const adjusted = await adjustStock(
      product._id,
      { change: newStock - product.stock, reason: "adjustment", note: "Edited from product form" },
      adminId
    );
    product.stock = adjusted.stock;
  }

  // Remove images the admin took off the product from Cloudinary
  await deleteImagesFromCloudinary(removedImages);
  return product.toObject();
};

export const deleteProduct = async (id) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid product id");
  const product = await Product.findById(id);
  if (!product) throw new ApiError(404, "Product not found");

  // Products that were sold are archived instead, so reports/reviews stay intact
  if (product.soldCount > 0) {
    product.status = RECORD_STATUS.INACTIVE;
    await product.save();
    return { message: "Product has order history — it was deactivated instead of deleted", archived: true };
  }

  const images = [...product.images];
  await product.deleteOne();
  await Review.deleteMany({ productId: id });
  await deleteImagesFromCloudinary(images);
  return { message: "Product deleted", archived: false };
};

/* ============ PUBLIC / LIST ============ */

const SORTS = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  popular: { soldCount: -1 },
  rating: { ratingAverage: -1, ratingCount: -1 },
  name: { name: 1 },
  discount: { discount: -1 },
  // legacy values the old frontend sent
  "-createdAt": { createdAt: -1 },
  createdAt: { createdAt: 1 },
  price: { price: 1 },
  "-price": { price: -1 },
};

/* Category + all its sub-categories */
const categoryTreeIds = async (categoryIdOrSlug) => {
  const root = isValidObjectId(categoryIdOrSlug)
    ? await Category.findById(categoryIdOrSlug).select("_id")
    : await Category.findOne({ slug: categoryIdOrSlug.toLowerCase() }).select("_id");
  if (!root) throw new ApiError(404, "Category not found");
  const children = await Category.find({ parent: root._id }).select("_id").lean();
  return [root._id, ...children.map((c) => c._id)];
};

export const listProducts = async (query = {}, user) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 12 });
  const filter = {};

  // Customers/guests only ever see active products
  if (isAdmin(user)) {
    const status = qs(query.status);
    if (Object.values(RECORD_STATUS).includes(status)) filter.status = status;
  } else {
    filter.status = RECORD_STATUS.ACTIVE;
  }

  const search = qs(query.search);
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [{ name: rx }, { brand: rx }, { tags: search.toLowerCase() }, { sku: search.toUpperCase() }, { barcode: search }];
  }

  const category = qs(query.category);
  if (category) filter.categoryId = { $in: await categoryTreeIds(category) };

  const brand = qs(query.brand);
  if (brand) filter.brand = { $regex: `^${escapeRegex(brand)}$`, $options: "i" };

  const min = Number(qs(query.minPrice));
  const max = Number(qs(query.maxPrice));
  if (qs(query.minPrice) && Number.isFinite(min)) filter.price = { ...filter.price, $gte: min };
  if (qs(query.maxPrice) && Number.isFinite(max)) filter.price = { ...filter.price, $lte: max };

  if (qs(query.inStock) === "true") filter.stock = { $gt: 0 };
  if (qs(query.featured) === "true") filter.isFeatured = true;
  if (qs(query.onSale) === "true") filter.discount = { $gt: 0 };

  const sort = SORTS[qs(query.sort)] || SORTS.newest;

  let finder = Product.find(filter).populate("categoryId", "name slug").sort({ ...sort, _id: 1 }).skip(skip).limit(limit);
  if (isAdmin(user)) finder = finder.select("+costPrice");

  const [total, items] = await Promise.all([Product.countDocuments(filter), finder]);

  return { items: items.map((p) => p.toObject()), pagination: buildPagination(page, limit, total) };
};

/* :idOrSlug — /products/64f… or /products/olpers-milk-1l */
export const getProduct = async (idOrSlug, user) => {
  const filter = isValidObjectId(idOrSlug) ? { _id: idOrSlug } : { slug: String(idOrSlug).toLowerCase() };
  if (!isAdmin(user)) filter.status = RECORD_STATUS.ACTIVE;

  let finder = Product.findOne(filter).populate("categoryId", "name slug");
  if (isAdmin(user)) finder = finder.select("+costPrice");

  const product = await finder;
  if (!product) throw new ApiError(404, "Product not found");
  return product.toObject();
};

export const getRelatedProducts = async (idOrSlug, limit = 8) => {
  const product = await getProduct(idOrSlug);
  const items = await Product.find({
    _id: { $ne: product._id },
    categoryId: product.categoryId?._id || product.categoryId,
    status: RECORD_STATUS.ACTIVE,
    stock: { $gt: 0 },
  })
    .sort({ soldCount: -1 })
    .limit(Math.min(Number(limit) || 8, 20));
  return items.map((p) => p.toObject());
};

export const listBrands = async () => {
  const brands = await Product.distinct("brand", { status: RECORD_STATUS.ACTIVE, brand: { $ne: "" } });
  return brands.sort((a, b) => a.localeCompare(b));
};
