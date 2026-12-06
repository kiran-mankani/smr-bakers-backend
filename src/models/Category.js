import mongoose from "mongoose";
import { RECORD_STATUS } from "../constants/index.js";
import { slugify, randomCode } from "../utils/helpers.js";

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters"],
      maxlength: [60, "Name cannot exceed 60 characters"],
    },
    slug: { type: String, trim: true, lowercase: true },
    description: {
      type: String,
      trim: true,
      maxlength: [300, "Description cannot exceed 300 characters"],
      default: "",
    },
    image: { type: String, trim: true, default: "" },
    icon: { type: String, trim: true, default: "" },
    /* Sub-categories: e.g. Dairy → Milk, Yogurt, Cheese */
    parent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
      index: true,
    },
    sortOrder: { type: Number, default: 0 },
    isFeatured: { type: Boolean, default: false },
    status: {
      type: String,
      enum: Object.values(RECORD_STATUS),
      default: RECORD_STATUS.ACTIVE,
      index: true,
    },
  },
  { timestamps: true }
);

// Case-insensitive unique name
categorySchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
// sparse: legacy categories without a slug don't collide on null
categorySchema.index({ slug: 1 }, { unique: true, sparse: true });

categorySchema.pre("validate", async function () {
  if (!this.slug || this.isModified("name")) {
    let slug = slugify(this.name) || randomCode(6).toLowerCase();
    const clash = await this.constructor.exists({ slug, _id: { $ne: this._id } });
    if (clash) slug = `${slug}-${randomCode(4).toLowerCase()}`;
    this.slug = slug;
  }
});

const Category = mongoose.model("Category", categorySchema);
export default Category;
