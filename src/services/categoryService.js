import Category from "../models/Category.js";
import Product from "../models/Product.js";
import ApiError from "../utils/ApiError.js";
import { RECORD_STATUS, USER_ROLES } from "../constants/index.js";
import {
  escapeRegex,
  isValidObjectId,
  parsePagination,
  buildPagination,
  qs,
} from "../utils/helpers.js";

const isAdmin = (user) => user?.role === USER_ROLES.ADMIN;
const WRITABLE = ["name", "description", "image", "icon", "parent", "sortOrder", "isFeatured", "status"];

const pick = (p) => Object.fromEntries(WRITABLE.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));

const assertNameFree = async (name, excludeId) => {
  const clash = await Category.findOne({
    name: { $regex: `^${escapeRegex(name.trim())}$`, $options: "i" },
    ...(excludeId && { _id: { $ne: excludeId } }),
  });
  if (clash) throw new ApiError(409, "Category name already exists");
};

const assertParent = async (parentId, selfId) => {
  if (!parentId) return;
  if (!isValidObjectId(String(parentId))) throw new ApiError(400, "Invalid parent category id");
  if (selfId && String(parentId) === String(selfId)) throw new ApiError(400, "A category cannot be its own parent");
  const parent = await Category.findById(parentId);
  if (!parent) throw new ApiError(400, "Parent category not found");
  // Keep the tree two levels deep (Category → Sub-category)
  if (parent.parent) throw new ApiError(400, "Sub-categories cannot have their own sub-categories");
};

/* ============ ADMIN ============ */

export const createCategory = async (payload) => {
  await assertNameFree(payload.name);
  await assertParent(payload.parent);
  const category = await Category.create(pick(payload));
  return category.toObject();
};

export const updateCategory = async (id, payload) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid category id");
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, "Category not found");

  if (payload.name && payload.name.trim() !== category.name) await assertNameFree(payload.name, id);
  if (payload.parent !== undefined) {
    await assertParent(payload.parent, id);
    if (payload.parent && (await Category.exists({ parent: id }))) {
      throw new ApiError(400, "This category has sub-categories, so it can't become a sub-category");
    }
  }

  category.set({ ...pick(payload), ...(payload.parent === "" && { parent: null }) });
  await category.save();
  return category.toObject();
};

export const deleteCategory = async (id) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid category id");
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, "Category not found");

  const [productCount, childCount] = await Promise.all([
    Product.countDocuments({ categoryId: id }),
    Category.countDocuments({ parent: id }),
  ]);
  if (productCount) throw new ApiError(400, `Move or delete the ${productCount} product(s) in this category first`);
  if (childCount) throw new ApiError(400, `Delete the ${childCount} sub-categor(ies) first`);

  await category.deleteOne();
  return { message: "Category deleted" };
};

/* ============ PUBLIC / LIST ============ */

/* ?parent=root → top level only; ?parent=<id> → its children */
export const listCategories = async (query = {}, user) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 50 });
  const filter = {};

  if (isAdmin(user)) {
    const status = qs(query.status);
    if (Object.values(RECORD_STATUS).includes(status)) filter.status = status;
  } else {
    filter.status = RECORD_STATUS.ACTIVE;
  }

  const search = qs(query.search);
  if (search) filter.name = { $regex: escapeRegex(search), $options: "i" };

  const parent = qs(query.parent);
  if (parent === "root") filter.parent = null;
  else if (parent) {
    if (!isValidObjectId(parent)) throw new ApiError(400, "Invalid parent id");
    filter.parent = parent;
  }
  if (qs(query.featured) === "true") filter.isFeatured = true;

  const [total, items] = await Promise.all([
    Category.countDocuments(filter),
    Category.find(filter).populate("parent", "name slug").sort({ sortOrder: 1, name: 1 }).skip(skip).limit(limit).lean(),
  ]);

  return { items, pagination: buildPagination(page, limit, total) };
};

/* Full menu: top-level categories with their children nested */
export const getCategoryTree = async () => {
  const all = await Category.find({ status: RECORD_STATUS.ACTIVE }).sort({ sortOrder: 1, name: 1 }).lean();
  const byParent = new Map();
  for (const c of all) {
    const key = c.parent ? String(c.parent) : "root";
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(c);
  }
  return (byParent.get("root") || []).map((c) => ({ ...c, children: byParent.get(String(c._id)) || [] }));
};

export const getCategory = async (idOrSlug, user) => {
  const filter = isValidObjectId(idOrSlug) ? { _id: idOrSlug } : { slug: String(idOrSlug).toLowerCase() };
  if (!isAdmin(user)) filter.status = RECORD_STATUS.ACTIVE;

  const category = await Category.findOne(filter).populate("parent", "name slug").lean();
  if (!category) throw new ApiError(404, "Category not found");

  const children = await Category.find({ parent: category._id, ...(!isAdmin(user) && { status: RECORD_STATUS.ACTIVE }) })
    .sort({ sortOrder: 1, name: 1 })
    .lean();
  return { ...category, children };
};
