import User from "../models/User.js";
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
