import { Router } from "express";
import * as user from "../controllers/userController.js";
import {
  updateProfileValidator,
  changePasswordValidator,
  deleteAccountValidator,
  createAddressValidator,
  updateAddressValidator,
  addressIdValidator,
  deviceTokenValidator,
} from "../validators/userValidator.js";
import validate from "../middleware/validateMiddleware.js";
import { protect } from "../middleware/authMiddleware.js";
import { uploadAvatarImage } from "../middleware/uploadMiddleware.js";

const router = Router();

router.use(protect);

/* Profile */
router.get("/me", user.getMe);
router.get("/profile", user.getMe); // alias kept for the existing frontend
router.put("/profile", updateProfileValidator, validate, user.updateProfile);
router.put("/change-password", changePasswordValidator, validate, user.changePassword);
router.post("/avatar", uploadAvatarImage, user.uploadAvatar);
router.delete("/me", deleteAccountValidator, validate, user.deleteMe);

/* Saved delivery addresses */
router.get("/addresses", user.getAddresses);
router.post("/addresses", createAddressValidator, validate, user.addAddress);
router.put("/addresses/:addressId", updateAddressValidator, validate, user.updateAddress);
router.patch("/addresses/:addressId/default", addressIdValidator, validate, user.setDefaultAddress);
router.delete("/addresses/:addressId", addressIdValidator, validate, user.deleteAddress);

/* Firebase push tokens */
router.post("/devices", deviceTokenValidator, validate, user.registerDevice);
router.delete("/devices", deviceTokenValidator, validate, user.unregisterDevice);

export default router;
