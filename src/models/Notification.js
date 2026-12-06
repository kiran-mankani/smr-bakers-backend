import mongoose from "mongoose";
import { NOTIFICATION_TYPES } from "../constants/index.js";

/* In-app notification inbox. Every push sent through Firebase is also
   stored here so the user can see it in the app's bell icon even if
   the push was missed (app closed, permission denied, etc.). */
const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      default: NOTIFICATION_TYPES.SYSTEM,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 500 },
    image: { type: String, default: "" },
    /* Deep-link payload for the frontend, e.g. { orderId, screen: "order" } */
    data: { type: Map, of: String, default: {} },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
    pushSent: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1 });
// Auto-delete after 90 days to keep the collection small
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
