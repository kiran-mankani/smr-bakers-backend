import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import * as userService from "../services/userService.js";
import * as notificationService from "../services/notificationService.js";

const ok = (res, data, message, status = 200) => res.status(status).json(new ApiResponse(status, data, message));

/* ============ Profile ============ */
export const getMe = asyncHandler(async (req, res) => ok(res, await userService.getMyProfile(req.user._id), "Profile fetched"));

export const updateProfile = asyncHandler(async (req, res) =>
  ok(res, await userService.updateMyProfile(req.user._id, req.body), "Profile updated")
);

export const changePassword = asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  ok(res, await userService.changeMyPassword(req.user._id, oldPassword, newPassword), "Password changed");
});

/* File is stored on Cloudinary by the upload middleware; req.file.path is its URL */
export const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) throw new ApiError(400, "No image uploaded");
  ok(res, await userService.updateAvatar(req.user._id, req.file.path), "Avatar uploaded");
});

export const deleteMe = asyncHandler(async (req, res) =>
  ok(res, await userService.deleteMyAccount(req.user._id, req.body), "Account deleted")
);

/* ============ Addresses ============ */
export const getAddresses = asyncHandler(async (req, res) =>
  ok(res, await userService.listAddresses(req.user._id), "Addresses fetched")
);
export const addAddress = asyncHandler(async (req, res) =>
  ok(res, await userService.addAddress(req.user._id, req.body), "Address added", 201)
);
export const updateAddress = asyncHandler(async (req, res) =>
  ok(res, await userService.updateAddress(req.user._id, req.params.addressId, req.body), "Address updated")
);
export const deleteAddress = asyncHandler(async (req, res) =>
  ok(res, await userService.deleteAddress(req.user._id, req.params.addressId), "Address deleted")
);
export const setDefaultAddress = asyncHandler(async (req, res) =>
  ok(res, await userService.setDefaultAddress(req.user._id, req.params.addressId), "Default address updated")
);

/* ============ Push devices (Firebase) ============ */
export const registerDevice = asyncHandler(async (req, res) =>
  ok(res, await notificationService.registerDeviceToken(req.user._id, req.body), "Device registered")
);
export const unregisterDevice = asyncHandler(async (req, res) =>
  ok(res, await notificationService.removeDeviceToken(req.user._id, req.body.token), "Device unregistered")
);
