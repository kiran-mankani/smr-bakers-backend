import { Router } from "express";
import * as notification from "../controllers/notificationController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = Router();

router.use(protect);

router.get("/", notification.list); // ?unread=true&page=1
router.patch("/read-all", notification.markAllRead);
router.patch("/:id/read", notification.markRead);
router.delete("/:id", notification.remove);

export default router;
