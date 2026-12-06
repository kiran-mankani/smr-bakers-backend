import mongoose from "mongoose";
import { PRODUCT_UNITS, RECORD_STATUS } from "../constants/index.js";
import { slugify, randomCode, discountedPrice } from "../utils/helpers.js";

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters"],
      maxlength: [120, "Name cannot exceed 120 characters"],
    },
    slug: { type: String, trim: true, lowercase: true },
    description: {
      type: String,
      required: [true, "Description is required"],
      trim: true,
      maxlength: [2000, "Description cannot exceed 2000 characters"],
    },

    /* Identification */
    sku: { type: String, trim: true, uppercase: true, maxlength: 40 },
    barcode: { type: String, trim: true, maxlength: 40 },

    /* Pricing (PKR) */
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0.01, "Price must be greater than 0"],
    },
    /* Purchase cost — admin only, used for profit reports */
    costPrice: { type: Number, min: 0, default: 0, select: false },
    discount: {
      type: Number,
      default: 0,
      min: [0, "Discount cannot be negative"],
      max: [100, "Discount cannot exceed 100"],
    },

    /* Pack size: e.g. unit "kg", unitValue 1  → "1 kg";  unit "ml", 500 → "500 ml" */
    unit: { type: String, enum: PRODUCT_UNITS, default: "piece" },
    unitValue: { type: Number, min: 0, default: 1 },

    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: [true, "Category is required"],
      index: true,
    },
    brand: {
      type: String,
      trim: true,
      maxlength: [60, "Brand cannot exceed 60 characters"],
      default: "",
    },
    tags: {
      type: [{ type: String, trim: true, lowercase: true, maxlength: 30 }],
      default: [],
    },

    /* Inventory */
    stock: {
      type: Number,
      required: [true, "Stock is required"],
      min: [0, "Stock cannot be negative"],
      validate: {
        validator: Number.isInteger,
        message: "Stock must be a whole number",
      },
    },
    lowStockThreshold: { type: Number, min: 0, default: 5 },
    /* Per-order cap so one customer can't buy out a promo item */
    maxOrderQuantity: { type: Number, min: 1, default: 20 },
    soldCount: { type: Number, min: 0, default: 0 },

    images: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 5,
        message: "Maximum 5 images allowed",
      },
    },

    /* Reviews (denormalised for fast listing/sorting) */
    ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },

    isFeatured: { type: Boolean, default: false, index: true },
    status: {
      type: String,
      enum: Object.values(RECORD_STATUS),
      default: RECORD_STATUS.ACTIVE,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

productSchema.index({ slug: 1 }, { unique: true, sparse: true });
productSchema.index({ sku: 1 }, { unique: true, sparse: true });
productSchema.index({ status: 1, categoryId: 1, createdAt: -1 });
productSchema.index({ name: "text", brand: "text", tags: "text" }, { weights: { name: 5, brand: 2, tags: 1 } });

productSchema.pre("validate", async function () {
  if (!this.slug || this.isModified("name")) {
    let slug = slugify(this.name) || randomCode(6).toLowerCase();
    const clash = await this.constructor.exists({ slug, _id: { $ne: this._id } });
    if (clash) slug = `${slug}-${randomCode(4).toLowerCase()}`;
    this.slug = slug;
  }
});

/* ✅ Computed fields — included in every toObject() / toJSON() */
productSchema.virtual("finalPrice").get(function () {
  return discountedPrice(this.price, this.discount);
});

productSchema.virtual("stockStatus").get(function () {
  if (this.stock <= 0) return "out-of-stock";
  if (this.stock <= (this.lowStockThreshold ?? 5)) return "low-stock";
  return "in-stock";
});

productSchema.virtual("inStock").get(function () {
  return this.stock > 0;
});

const Product = mongoose.model("Product", productSchema);
export default Product;
