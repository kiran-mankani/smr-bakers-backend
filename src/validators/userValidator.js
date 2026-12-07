import { body, param } from "express-validator";
import { STRONG_PASSWORD_REGEX, STRONG_PASSWORD_MESSAGE, PK_PHONE_REGEX } from "./authValidator.js";
import { deliveryAreaMessage, isDeliveryCity } from "../utils/deliveryArea.js";

export const updateProfileValidator = [
  body("name").optional().isString().trim().isLength({ min: 2, max: 50 }).withMessage("Name must be 2–50 characters"),
  body("phone")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .matches(PK_PHONE_REGEX)
    .withMessage("Enter a valid Pakistani mobile number (03XXXXXXXXX)"),
  body("gender").optional().isIn(["male", "female", "other", ""]).withMessage("Invalid gender"),
  body("dateOfBirth").optional({ values: "falsy" }).isISO8601().withMessage("Invalid date of birth").toDate(),
  body("bio").optional().isString().isLength({ max: 500 }).withMessage("Bio cannot exceed 500 characters"),
  body("language").optional().isIn(["en", "ur"]).withMessage("Language must be 'en' or 'ur'"),
  body("notificationPreferences").optional().isObject(),
  body("notificationPreferences.orderUpdates").optional().isBoolean().toBoolean(),
  body("notificationPreferences.promotions").optional().isBoolean().toBoolean(),
];

export const deleteAccountValidator = [
  body("password").optional().isString().isLength({ max: 128 }),
  body("confirmation").isString().trim().equals("DELETE").withMessage("Type DELETE to confirm"),
];

export const changePasswordValidator = [
  body("oldPassword").isString().notEmpty().withMessage("Current password is required"),
  body("newPassword").isString().matches(STRONG_PASSWORD_REGEX).withMessage(STRONG_PASSWORD_MESSAGE),
];

/* Used for saved addresses and for an inline checkout address.
   `when` gates the whole rule set (must be applied FIRST in the chain —
   .if() only affects validators chained after it). */
export const addressRules = (prefix = "", { optional = false, when } = {}) => {
  const f = (name) => {
    const chain = body(`${prefix}${name}`);
    return when ? chain.if(when) : chain;
  };
  const required = (name, label) =>
    optional
      ? f(name).optional()
      : f(name).exists({ values: "falsy" }).withMessage(`${label} is required`).bail();

  return [
    f("label").optional().isString().trim().isLength({ max: 30 }),
    required("fullName", "Full name").isString().trim().isLength({ max: 60 }).withMessage("Full name cannot exceed 60 characters"),
    required("phone", "Phone")
      .isString()
      .trim()
      .matches(PK_PHONE_REGEX)
      .withMessage("Enter a valid Pakistani mobile number (03XXXXXXXXX)"),
    required("addressLine", "Address").isString().trim().isLength({ max: 200 }).withMessage("Address cannot exceed 200 characters"),
    f("area").optional().isString().trim().isLength({ max: 80 }),
    required("city", "City")
      .isString()
      .trim()
      .isLength({ max: 50 })
      .withMessage("City cannot exceed 50 characters")
      .bail()
      .custom((city) => isDeliveryCity(city))
      .withMessage(() => deliveryAreaMessage()),
    f("province").optional().isString().trim().isLength({ max: 50 }),
    f("postalCode").optional({ values: "falsy" }).isString().trim().matches(/^\d{5}$/).withMessage("Postal code must be 5 digits"),
    f("landmark").optional().isString().trim().isLength({ max: 100 }),
    f("location.lat").optional().isFloat({ min: -90, max: 90 }).toFloat(),
    f("location.lng").optional().isFloat({ min: -180, max: 180 }).toFloat(),
    f("isDefault").optional().isBoolean().toBoolean(),
  ];
};

export const createAddressValidator = addressRules();
export const updateAddressValidator = [param("addressId").isMongoId(), ...addressRules("", { optional: true })];
export const addressIdValidator = [param("addressId").isMongoId().withMessage("Invalid address id")];

export const deviceTokenValidator = [
  body("token").isString().trim().isLength({ min: 20, max: 4096 }).withMessage("Valid FCM token is required"),
  body("platform").optional().isIn(["web", "android", "ios"]),
];
