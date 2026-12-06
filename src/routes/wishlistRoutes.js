import { Router } from "express";
import * as wishlist from "../controllers/wishlistController.js";
import { productIdParamValidator } from "../validators/cartValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";

const router = Router();

router.use(protect);

router.get("/", wishlist.get);
router.post("/:productId", productIdParamValidator, validate, wishlist.add);
router.delete("/:productId", productIdParamValidator, validate, wishlist.remove);

export default router;
