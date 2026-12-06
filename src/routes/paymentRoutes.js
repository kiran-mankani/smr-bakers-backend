import { Router } from "express";
import { param } from "express-validator";
import * as payment from "../controllers/paymentController.js";
import validate from "../middleware/validateMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";

const router = Router();
const orderIdParam = [param("orderId").isMongoId().withMessage("Invalid order id"), validate];

router.get("/methods", payment.getMethods);

/* Gateway callbacks — public, authenticity is verified inside
   (JazzCash: HMAC secure hash, Easypaisa: server-side inquiry) */
router.post("/jazzcash/callback", payment.jazzcashCallback);
router.get("/easypaisa/callback", payment.easypaisaCallback);
router.post("/easypaisa/callback", payment.easypaisaCallback);
router.all("/easypaisa/ipn", payment.easypaisaIpn);

/* Customer */
router.post("/:orderId/initiate", protect, ...orderIdParam, payment.initiate);
router.get("/:orderId/status", protect, ...orderIdParam, payment.status);

export default router;
