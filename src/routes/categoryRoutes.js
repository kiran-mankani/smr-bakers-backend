import { Router } from "express";
import * as category from "../controllers/categoryController.js";
import { createCategoryValidator, updateCategoryValidator } from "../validators/categoryValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect, authorize, optionalAuth } from "../middleware/authMiddleware.js";
import { USER_ROLES } from "../constants/index.js";

const router = Router();
const admin = [protect, authorize(USER_ROLES.ADMIN)];

/* -------- PUBLIC (browse / filter) -------- */
router.get("/", optionalAuth, category.getCategories);
router.get("/tree", category.getTree);
router.get("/:id", optionalAuth, category.getCategory); // id or slug

/* -------- ADMIN ONLY -------- */
router.post("/", ...admin, createCategoryValidator, validate, category.create);
router.put("/:id", ...admin, updateCategoryValidator, validate, category.update);
router.delete("/:id", ...admin, category.remove);

export default router;
