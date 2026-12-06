import { Router } from "express";
import * as cart from "../controllers/cartController.js";
import {
  addToCartValidator,
  updateCartItemValidator,
  productIdParamValidator,
  mergeCartValidator,
  applyCouponValidator,
} from "../validators/cartValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";

const router = Router();

router.use(protect);

router.get("/", cart.getMyCart);
router.post("/", addToCartValidator, validate, cart.add);
router.post("/merge", mergeCartValidator, validate, cart.merge);
router.put("/items/:productId", updateCartItemValidator, validate, cart.updateItem);
router.delete("/items/:productId", productIdParamValidator, validate, cart.removeItem);
router.delete("/", cart.clear);

router.post("/coupon", applyCouponValidator, validate, cart.applyCoupon);
router.delete("/coupon", cart.removeCoupon);

export default router;
