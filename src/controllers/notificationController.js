import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as notificationService from "../services/notificationService.js";

const ok = (res, data, message) => res.status(200).json(new ApiResponse(200, data, message));

export const list = asyncHandler(async (req, res) =>
  ok(res, await notificationService.listMyNotifications(req.user._id, req.query), "Notifications fetched")
);

export const markRead = asyncHandler(async (req, res) =>
  ok(res, await notificationService.markAsRead(req.user._id, req.params.id), "Marked as read")
);

export const markAllRead = asyncHandler(async (req, res) =>
  ok(res, await notificationService.markAllAsRead(req.user._id), "All marked as read")
);

export const remove = asyncHandler(async (req, res) =>
  ok(res, await notificationService.deleteNotification(req.user._id, req.params.id), "Notification deleted")
);
