import { body, param } from "express-validator";
import { RECORD_STATUS } from "../constants/index.js";

const rules = ({ isUpdate }) => [
  (isUpdate ? body("name").optional() : body("name"))
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Category name is required")
    .isLength({ min: 2, max: 60 })
    .withMessage("Name must be between 2 and 60 characters"),
  body("description").optional().isString().trim().isLength({ max: 300 }).withMessage("Description cannot exceed 300 characters"),
  body("image").optional().isString().trim(),
  body("icon").optional().isString().trim(),
  body("parent")
    .optional({ values: "null" })
    .custom((v) => v === "" || /^[a-f\d]{24}$/i.test(v))
    .withMessage("Invalid parent category id"),
  body("sortOrder").optional().isInt().toInt(),
  body("isFeatured").optional().isBoolean().toBoolean(),
  body("status").optional().isIn(Object.values(RECORD_STATUS)).withMessage("Status must be 'active' or 'inactive'"),
];

export const createCategoryValidator = rules({ isUpdate: false });
export const updateCategoryValidator = [param("id").isMongoId().withMessage("Invalid category id"), ...rules({ isUpdate: true })];
