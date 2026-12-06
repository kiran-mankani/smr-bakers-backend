import User from "../models/User.js";
import Order from "../models/Order.js";
import Cart from "../models/Cart.js";
import Wishlist from "../models/Wishlist.js";
import Review from "../models/Review.js";
import Notification from "../models/Notification.js";
import { ORDER_STATUS, PAYMENT_STATUS, USER_ROLES } from "../constants/index.js";
import { refreshProductRating } from "./reviewService.js";
import ApiError from "../utils/ApiError.js";
import { revokeAllUserTokens } from "../utils/tokenUtils.js";
import { deleteImagesFromCloudinary } from "../utils/cloudinaryUpload.js";
import { isValidObjectId } from "../utils/helpers.js";
import { MAX_ADDRESSES } from "../models/User.js";

export const getMyProfile = async (userId) => {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");
  return user.toSafeObject();
};

/**
 * Update allowed profile fields.
 * Email, role, isVerified and password are NOT updatable here.
 */
export const updateMyProfile = async (userId, payload) => {
  const updates = {};
  if (payload.name !== undefined) updates.name = String(payload.name).trim();
  if (payload.phone !== undefined) updates.phone = String(payload.phone).trim();

  for (const key of ["gender", "dateOfBirth", "bio", "language"]) {
    if (payload[key] !== undefined) updates[`profile.${key}`] = payload[key];
  }
  if (payload.notificationPreferences) {
    for (const key of ["orderUpdates", "promotions"]) {
      if (typeof payload.notificationPreferences[key] === "boolean") {
        updates[`notificationPreferences.${key}`] = payload.notificationPreferences[key];
      }
    }
  }

  if (Object.keys(updates).length === 0) throw new ApiError(400, "No valid profile fields to update");

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );
  if (!user) throw new ApiError(404, "User not found");
  return user.toSafeObject();
};

export const updateAvatar = async (userId, imageUrl) => {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");

  const oldImage = user.profile.profileImage;
  user.profile.profileImage = imageUrl;
  await user.save();

  if (oldImage && oldImage !== imageUrl) await deleteImagesFromCloudinary([oldImage]);
  return user.toSafeObject();
};

export const changeMyPassword = async (userId, oldPassword, newPassword) => {
  const user = await User.findById(userId).select("+password");
  if (!user) throw new ApiError(404, "User not found");
  if (!user.password) {
    throw new ApiError(400, "Your account uses Google sign-in and has no password yet. Use \"Forgot password\" on the sign-in screen to set one.");
  }

  if (!(await user.comparePassword(oldPassword))) throw new ApiError(400, "Current password is incorrect");
  if (oldPassword === newPassword) {
    throw new ApiError(400, "New password must be different from current password");
  }

  user.password = newPassword;
  await user.save();

  // Sign out every other session
  await revokeAllUserTokens(user._id);
  return { message: "Password updated successfully. Please login again." };
};

/* ============================ Addresses ============================ */

const ADDRESS_FIELDS = [
  "label",
  "fullName",
  "phone",
  "addressLine",
  "area",
  "city",
  "province",
  "postalCode",
  "landmark",
  "location",
  "isDefault",
];

const pickAddress = (payload) =>
  Object.fromEntries(ADDRESS_FIELDS.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k]]));

const ensureSingleDefault = (user, defaultId) => {
  user.addresses.forEach((a) => {
    a.isDefault = String(a._id) === String(defaultId);
  });
};

export const listAddresses = async (userId) => {
  const user = await User.findById(userId).select("addresses");
  if (!user) throw new ApiError(404, "User not found");
  return user.addresses;
};

export const addAddress = async (userId, payload) => {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");
  if (user.addresses.length >= MAX_ADDRESSES) {
    throw new ApiError(400, `You can save up to ${MAX_ADDRESSES} addresses`);
  }

  user.addresses.push(pickAddress(payload));
  const added = user.addresses[user.addresses.length - 1];
  if (payload.isDefault || user.addresses.length === 1) ensureSingleDefault(user, added._id);

  await user.save();
  return user.addresses;
};

export const updateAddress = async (userId, addressId, payload) => {
  if (!isValidObjectId(String(addressId))) throw new ApiError(400, "Invalid address id");
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");

  const address = user.addresses.id(addressId);
  if (!address) throw new ApiError(404, "Address not found");

  address.set(pickAddress(payload));
  if (payload.isDefault === true) ensureSingleDefault(user, address._id);

  await user.save();
  return user.addresses;
};

export const deleteAddress = async (userId, addressId) => {
  if (!isValidObjectId(String(addressId))) throw new ApiError(400, "Invalid address id");
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");

  const address = user.addresses.id(addressId);
  if (!address) throw new ApiError(404, "Address not found");

  const wasDefault = address.isDefault;
  address.deleteOne();
  if (wasDefault && user.addresses.length) user.addresses[0].isDefault = true;

  await user.save();
  return user.addresses;
};

export const setDefaultAddress = async (userId, addressId) => {
  if (!isValidObjectId(String(addressId))) throw new ApiError(400, "Invalid address id");
  const user = await User.findById(userId);
  if (!user) throw new ApiError(404, "User not found");
  if (!user.addresses.id(addressId)) throw new ApiError(404, "Address not found");

  ensureSingleDefault(user, addressId);
  await user.save();
  return user.addresses;
};

/* ============================ Delete account ============================ */

/* Orders still on their way to the customer */
const OPEN_ORDER_STATUSES = [ORDER_STATUS.PENDING, ORDER_STATUS.CONFIRMED, ORDER_STATUS.PACKED, ORDER_STATUS.OUT_FOR_DELIVERY];

export const DELETE_CONFIRMATION = "DELETE";

/**
 * Permanently delete the customer's account (Google Play requirement).
 *
 * Personal data is erased; the user record itself is kept as an anonymous
 * stub so existing orders, payments and coupon usage stay consistent for the
 * store's accounts. The email is freed, so the person can sign up again later.
 */
export const deleteMyAccount = async (userId, { password, confirmation } = {}) => {
  const user = await User.findById(userId).select("+password");
  if (!user || user.deletedAt) throw new ApiError(404, "User not found");
  if (user.role === USER_ROLES.ADMIN) throw new ApiError(403, "Admin accounts can't be deleted from the app");

  if (confirmation !== DELETE_CONFIRMATION) throw new ApiError(400, `Type ${DELETE_CONFIRMATION} to confirm`);
  // Google-only accounts have no password; the typed confirmation is enough for them
  if (user.password && !(await user.comparePassword(password || ""))) {
    throw new ApiError(400, "Password is incorrect");
  }

  const [openOrders, pendingRefunds] = await Promise.all([
    Order.countDocuments({ userId, orderStatus: { $in: OPEN_ORDER_STATUSES } }),
    Order.countDocuments({ userId, "payment.status": PAYMENT_STATUS.REFUND_PENDING }),
  ]);
  if (openOrders) {
    throw new ApiError(
      409,
      `You have ${openOrders} order${openOrders === 1 ? "" : "s"} in progress. Cancel ${openOrders === 1 ? "it" : "them"} or wait for delivery, then try again.`
    );
  }
  if (pendingRefunds) {
    throw new ApiError(409, "A refund is still being processed for one of your orders. Please try again once it is completed.");
  }

  const avatar = user.profile?.profileImage;

  // Remove reviews, then refresh the rating of every product they were on
  const reviewedProducts = await Review.distinct("productId", { userId });
  await Promise.all([
    Review.deleteMany({ userId }),
    Cart.deleteMany({ userId }),
    Wishlist.deleteMany({ userId }),
    Notification.deleteMany({ userId }),
    revokeAllUserTokens(userId),
  ]);
  await Promise.all(reviewedProducts.map((id) => refreshProductRating(id)));

  // Strip contact details from the order history (kept for the store's sales records)
  await Order.updateMany(
    { userId },
    {
      $set: {
        "shippingAddress.fullName": "Deleted user",
        "shippingAddress.phone": "-",
        "shippingAddress.addressLine": "Removed at customer's request",
        "shippingAddress.landmark": "",
        "shippingAddress.postalCode": "",
      },
      $unset: { "shippingAddress.location": "" },
    }
  );

  // Anonymise the account itself. updateOne skips validators/hooks on purpose.
  await User.updateOne(
    { _id: userId },
    {
      $set: {
        name: "Deleted user",
        email: `deleted-${userId}@deleted.invalid`,
        phone: "",
        isActive: false,
        isVerified: false,
        deletedAt: new Date(),
        addresses: [],
        deviceTokens: [],
        profile: { profileImage: "", gender: "", bio: "", language: "en" },
        notificationPreferences: { orderUpdates: false, promotions: false },
        passwordChangedAt: new Date(),
      },
      $unset: {
        password: "",
        googleId: "",
        otp: "",
        otpExpiry: "",
        resetOtp: "",
        resetOtpExpiry: "",
        lastLoginAt: "",
        blockedReason: "",
      },
    }
  );

  if (avatar) await deleteImagesFromCloudinary([avatar]).catch(() => {});
  return { message: "Your account has been deleted." };
};
