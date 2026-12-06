import { Router } from "express";
import * as product from "../controllers/productController.js";
import { createProductValidator, updateProductValidator } from "../validators/productValidator.js";
import { createReviewValidator, updateReviewValidator, reviewIdValidator } from "../validators/reviewValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect, authorize, optionalAuth } from "../middleware/authMiddleware.js";
import { uploadProductImages } from "../middleware/uploadMiddleware.js";
import { USER_ROLES } from "../constants/index.js";

const router = Router();
const admin = [protect, authorize(USER_ROLES.ADMIN)];

/* Public — static paths must come before "/:id" */
router.get("/", optionalAuth, product.getProducts);
router.get("/brands", product.getBrands);

/* Reviews (own review edit/delete) */
router.put("/reviews/:reviewId", protect, updateReviewValidator, validate, product.updateReview);
router.delete("/reviews/:reviewId", protect, reviewIdValidator, validate, product.deleteReview);

/* :id accepts a Mongo id or a slug */
router.get("/:id", optionalAuth, product.getProduct);
router.get("/:id/related", product.getRelated);
router.get("/:id/reviews", product.getReviews);
router.post("/:id/reviews", protect, createReviewValidator, validate, product.addReview);

/* Admin */
router.post("/upload", ...admin, uploadProductImages, product.uploadImages);
router.post("/", ...admin, createProductValidator, validate, product.create);
router.put("/:id", ...admin, updateProductValidator, validate, product.update);
router.delete("/:id", ...admin, product.remove);

export default router;
