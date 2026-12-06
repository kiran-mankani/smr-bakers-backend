import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging as getFcm } from "firebase-admin/messaging";
import env from "./env.js";

/* =====================================================================
   Firebase Admin SDK — used only for FCM push notifications.
   If no credentials are configured the app still runs: in-app
   notifications are stored in MongoDB, push delivery is skipped.
   ===================================================================== */

let messaging = null;

if (env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
  try {
    const serviceAccount = JSON.parse(
      Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8")
    );
    if (!getApps().length) {
      initializeApp({ credential: cert(serviceAccount) });
    }
    messaging = getFcm();
    console.log("✅ Firebase Admin initialised (push notifications enabled)");
  } catch (err) {
    console.error("❌ Firebase init failed — push disabled:", err.message);
  }
} else {
  console.warn("⚠️  FIREBASE_SERVICE_ACCOUNT_BASE64 not set — push notifications disabled");
}

export const getMessaging = () => messaging;
