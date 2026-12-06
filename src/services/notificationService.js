import Notification from "../models/Notification.js";
import User, { MAX_DEVICE_TOKENS } from "../models/User.js";
import ApiError from "../utils/ApiError.js";
import { getMessaging } from "../config/firebase.js";
import { NOTIFICATION_TYPES, USER_ROLES } from "../constants/index.js";
import { parsePagination, buildPagination, isValidObjectId } from "../utils/helpers.js";
import env from "../config/env.js";

/* FCM error codes meaning "this token is dead, forget it" */
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const FCM_BATCH_SIZE = 500; // FCM multicast hard limit

/* FCM `data` values must all be strings */
const toStringMap = (data = {}) =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, String(v)])
  );

/* =====================================================================
   Low-level push. Never throws — a failed push must never fail the
   business action (placing an order, changing status, ...).
   ===================================================================== */
const pushToTokens = async (tokens, { title, body, image, data }) => {
  const messaging = getMessaging();
  if (!messaging || tokens.length === 0) return { sent: 0, deadTokens: [] };

  let sent = 0;
  const deadTokens = [];

  for (let i = 0; i < tokens.length; i += FCM_BATCH_SIZE) {
    const batch = tokens.slice(i, i + FCM_BATCH_SIZE);
    try {
      const res = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title, body, ...(image && { imageUrl: image }) },
        data: toStringMap(data),
        // Web push click-through only accepts absolute HTTPS links
        ...(data?.link?.startsWith("https://") && { webpush: { fcmOptions: { link: data.link } } }),
        android: { priority: "high", notification: { sound: "default" } },
        apns: { payload: { aps: { sound: "default" } } },
      });
      sent += res.successCount;
      res.responses.forEach((r, idx) => {
        if (!r.success && DEAD_TOKEN_CODES.has(r.error?.code)) deadTokens.push(batch[idx]);
      });
    } catch (err) {
      console.error("⚠️  FCM send failed:", err.message);
    }
  }

  if (deadTokens.length) {
    await User.updateMany({}, { $pull: { deviceTokens: { token: { $in: deadTokens } } } }).catch(() => {});
  }

  return { sent, deadTokens };
};

/* =====================================================================
   Notify one or many users: stores an in-app notification for each
   and sends a push to all their registered devices.
   `preference` (orderUpdates | promotions) lets users opt out of push.
   ===================================================================== */
export const notifyUsers = async (userIds, { type = NOTIFICATION_TYPES.SYSTEM, title, body, image = "", data = {} }, { preference } = {}) => {
  try {
    const ids = [...new Set(userIds.map(String))];
    if (ids.length === 0) return;

    const users = await User.find({ _id: { $in: ids }, isActive: true }).select(
      "+deviceTokens notificationPreferences"
    );
    if (users.length === 0) return;

    let link = data.link || (data.orderId ? `/orders/${data.orderId}` : undefined);
    if (link?.startsWith("/")) link = `${env.CLIENT_URL}${link}`;
    const payloadData = { ...data, type, ...(link && { link }) };

    await Notification.insertMany(
      users.map((u) => ({ userId: u._id, type, title, body, image, data: toStringMap(payloadData) })),
      { ordered: false }
    );

    const tokens = users
      .filter((u) => !preference || u.notificationPreferences?.[preference] !== false)
      .flatMap((u) => (u.deviceTokens || []).map((t) => t.token));

    await pushToTokens(tokens, { title, body, image, data: payloadData });
  } catch (err) {
    console.error("⚠️  notifyUsers failed:", err.message);
  }
};

export const notifyUser = (userId, payload, options) => notifyUsers([userId], payload, options);

export const notifyAdmins = async (payload) => {
  const admins = await User.find({ role: USER_ROLES.ADMIN, isActive: true }).select("_id");
  return notifyUsers(
    admins.map((a) => a._id),
    payload
  );
};

/* =====================================================================
   Device token registration (called by the frontend after the user
   grants notification permission and Firebase gives it a token)
   ===================================================================== */
export const registerDeviceToken = async (userId, { token, platform = "web" }) => {
  // A device belongs to one account at a time (shared phone / re-login)
  await User.updateMany({ _id: { $ne: userId } }, { $pull: { deviceTokens: { token } } });

  const user = await User.findById(userId).select("+deviceTokens");
  if (!user) throw new ApiError(404, "User not found");

  const existing = user.deviceTokens.find((t) => t.token === token);
  if (existing) {
    existing.lastUsedAt = new Date();
    existing.platform = platform;
  } else {
    user.deviceTokens.push({ token, platform, lastUsedAt: new Date() });
    // Keep only the most recently used devices
    user.deviceTokens.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
    user.deviceTokens = user.deviceTokens.slice(0, MAX_DEVICE_TOKENS);
  }
  await user.save();
  return { message: "Device registered for notifications" };
};

export const removeDeviceToken = async (userId, token) => {
  await User.updateOne({ _id: userId }, { $pull: { deviceTokens: { token } } });
  return { message: "Device unregistered" };
};

/* =====================================================================
   Inbox
   ===================================================================== */
export const listMyNotifications = async (userId, query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 50 });
  const filter = { userId };
  if (query.unread === "true") filter.isRead = false;

  const [total, unreadCount, items] = await Promise.all([
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, isRead: false }),
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  return { items, unreadCount, pagination: buildPagination(page, limit, total) };
};

export const markAsRead = async (userId, id) => {
  if (!isValidObjectId(id)) throw new ApiError(400, "Invalid notification id");
  const n = await Notification.findOneAndUpdate(
    { _id: id, userId },
    { $set: { isRead: true, readAt: new Date() } },
    { returnDocument: "after" }
  ).lean();
  if (!n) throw new ApiError(404, "Notification not found");
  return n;
};

export const markAllAsRead = async (userId) => {
  const res = await Notification.updateMany(
    { userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  return { updated: res.modifiedCount };
};

export const deleteNotification = async (userId, id) => {
  if (!isValidObjectId(id)) throw new ApiError(400, "Invalid notification id");
  const res = await Notification.deleteOne({ _id: id, userId });
  if (res.deletedCount === 0) throw new ApiError(404, "Notification not found");
  return { message: "Notification deleted" };
};

/* =====================================================================
   Admin broadcast (promotions / announcements)
   audience: "customers" | "all"
   ===================================================================== */
export const broadcastNotification = async ({ title, body, image, link, audience = "customers" }) => {
  const filter = { isActive: true, isVerified: true };
  if (audience === "customers") filter.role = USER_ROLES.CUSTOMER;

  const users = await User.find(filter).select("_id").lean();
  // Fire-and-forget so the admin isn't left waiting on thousands of pushes
  notifyUsers(
    users.map((u) => u._id),
    { type: NOTIFICATION_TYPES.PROMOTION, title, body, image, data: { ...(link && { link }) } },
    { preference: "promotions" }
  );
  return { message: "Broadcast queued", recipients: users.length };
};
