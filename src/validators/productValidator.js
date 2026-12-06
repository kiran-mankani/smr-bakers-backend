import { body, param } from "express-validator";
import { PRODUCT_UNITS, RECORD_STATUS } from "../constants/index.js";

const rules = ({ isUpdate }) => {
  const opt = (chain) => (isUpdate ? chain.optional() : chain);
  return [
    opt(body("name"))
      .isString()
      .trim()
      .isLength({ min: 2, max: 120 })
      .withMessage("Name must be between 2 and 120 characters"),
    opt(body("description"))
      .isString()
      .trim()
      .notEmpty()
      .withMessage("Description is required")
      .isLength({ max: 2000 })
      .withMessage("Description cannot exceed 2000 characters"),
    opt(body("price")).isFloat({ gt: 0 }).withMessage("Price must be greater than 0").toFloat(),
    body("costPrice").optional().isFloat({ min: 0 }).withMessage("Cost price must be ≥ 0").toFloat(),
    body("discount").optional().isFloat({ min: 0, max: 100 }).withMessage("Discount must be between 0 and 100").toFloat(),
    opt(body("categoryId")).isMongoId().withMessage("Invalid category id"),
    body("brand").optional().isString().trim().isLength({ max: 60 }).withMessage("Brand cannot exceed 60 characters"),
    body("sku").optional({ values: "falsy" }).isString().trim().isLength({ max: 40 }),
    body("barcode").optional({ values: "falsy" }).isString().trim().isLength({ max: 40 }),
    body("unit").optional().isIn(PRODUCT_UNITS).withMessage(`Unit must be one of: ${PRODUCT_UNITS.join(", ")}`),
    body("unitValue").optional().isFloat({ min: 0 }).toFloat(),
    opt(body("stock")).isInt({ min: 0 }).withMessage("Stock must be a whole number ≥ 0").toInt(),
    body("lowStockThreshold").optional().isInt({ min: 0 }).toInt(),
    body("maxOrderQuantity").optional().isInt({ min: 1 }).toInt(),
    body("tags").optional().isArray({ max: 20 }).withMessage("Tags must be an array (max 20)"),
    body("tags.*").optional().isString().trim().isLength({ max: 30 }),
    body("images").optional().isArray({ max: 5 }).withMessage("Images must be an array of up to 5 URLs"),
    body("images.*").optional().isURL({ protocols: ["https", "http"] }).withMessage("Each image must be a URL"),
    body("isFeatured").optional().isBoolean().toBoolean(),
    body("status").optional().isIn(Object.values(RECORD_STATUS)).withMessage("Status must be 'active' or 'inactive'"),
  ];
};

export const createProductValidator = rules({ isUpdate: false });
export const updateProductValidator = [param("id").isMongoId().withMessage("Invalid product id"), ...rules({ isUpdate: true })];
