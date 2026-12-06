import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as categoryService from "../services/categoryService.js";

const ok = (res, data, message, status = 200) => res.status(status).json(new ApiResponse(status, data, message));

/* ============ PUBLIC ============ */
export const getCategories = asyncHandler(async (req, res) =>
  ok(res, await categoryService.listCategories(req.query, req.user), "Categories fetched")
);
export const getTree = asyncHandler(async (req, res) => ok(res, await categoryService.getCategoryTree(), "Category tree fetched"));
export const getCategory = asyncHandler(async (req, res) =>
  ok(res, await categoryService.getCategory(req.params.id, req.user), "Category fetched")
);

/* ============ ADMIN ============ */
export const create = asyncHandler(async (req, res) =>
  ok(res, await categoryService.createCategory(req.body), "Category created", 201)
);
export const update = asyncHandler(async (req, res) =>
  ok(res, await categoryService.updateCategory(req.params.id, req.body), "Category updated")
);
export const remove = asyncHandler(async (req, res) =>
  ok(res, await categoryService.deleteCategory(req.params.id), "Category deleted")
);
