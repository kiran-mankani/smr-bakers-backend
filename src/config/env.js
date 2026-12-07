import dotenv from "dotenv";

dotenv.config({ quiet: true });

/* =====================================================================
   Single source of truth for configuration.
   Everything else imports `env` instead of reading process.env directly,
   so a missing/typo'd variable fails fast at boot instead of at runtime.
   ===================================================================== */

const required = ["MONGO_URI", "JWT_SECRET", "JWT_REFRESH_SECRET"];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`❌ Missing required env vars: ${missing.join(", ")}`);
  process.exit(1);
}

const num = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const bool = (value, fallback = false) =>
  value === undefined ? fallback : ["1", "true", "yes"].includes(String(value).toLowerCase());

const list = (value, fallback = []) =>
  value ? value.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  PORT: num(process.env.PORT, 5000),

  /* Public URLs — API_URL is used to build payment-gateway callback URLs */
  CLIENT_URLS: list(process.env.CLIENT_URL, ["http://localhost:5173"]),
  get CLIENT_URL() {
    return this.CLIENT_URLS[0];
  },
  API_URL: (process.env.API_URL || `http://localhost:${num(process.env.PORT, 5000)}`).replace(/\/$/, ""),

  MONGO_URI: process.env.MONGO_URI,

  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "15m",
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || "30d",

  /* Google Sign-In — OAuth client ID(s) accepted as the ID-token audience.
     Comma separated; the WEB client ID is the one that matters (the mobile
     app requests tokens for it too). Empty = Google sign-in disabled. */
  GOOGLE_CLIENT_IDS: list(process.env.GOOGLE_CLIENT_ID),

  EMAIL_USER: process.env.EMAIL_USER,
  EMAIL_PASS: process.env.EMAIL_PASS,
  EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME || "Smr-bakers",

  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,

  /* Store / checkout rules (all amounts in PKR) */
  STORE_NAME: process.env.STORE_NAME || "Smr-bakers",
  CURRENCY: "PKR",
  DELIVERY_FEE: num(process.env.DELIVERY_FEE, 150),
  FREE_DELIVERY_THRESHOLD: num(process.env.FREE_DELIVERY_THRESHOLD, 3000),
  MIN_ORDER_AMOUNT: num(process.env.MIN_ORDER_AMOUNT, 500),
  COD_MAX_ORDER_AMOUNT: num(process.env.COD_MAX_ORDER_AMOUNT, 50000),
  /* Unpaid online orders are cancelled (and stock released) after this */
  PAYMENT_TIMEOUT_MINUTES: num(process.env.PAYMENT_TIMEOUT_MINUTES, 30),
  /* Cities we deliver to, comma separated. Addresses and orders elsewhere are refused. */
  DELIVERY_CITIES: list(process.env.DELIVERY_CITIES, ["Pano Akil"]),

  /* Firebase (push notifications) — base64 of the service-account JSON */
  FIREBASE_SERVICE_ACCOUNT_BASE64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,

  /* JazzCash — hosted checkout (Page Redirection) */
  JAZZCASH: {
    enabled: bool(process.env.JAZZCASH_ENABLED, false),
    merchantId: process.env.JAZZCASH_MERCHANT_ID,
    password: process.env.JAZZCASH_PASSWORD,
    integritySalt: process.env.JAZZCASH_INTEGRITY_SALT,
    sandbox: bool(process.env.JAZZCASH_SANDBOX, true),
  },

  /* Easypaisa — Easypay hosted checkout */
  EASYPAISA: {
    enabled: bool(process.env.EASYPAISA_ENABLED, false),
    storeId: process.env.EASYPAISA_STORE_ID,
    hashKey: process.env.EASYPAISA_HASH_KEY,
    username: process.env.EASYPAISA_USERNAME,
    password: process.env.EASYPAISA_PASSWORD,
    accountNum: process.env.EASYPAISA_ACCOUNT_NUM,
    sandbox: bool(process.env.EASYPAISA_SANDBOX, true),
  },
};

export default env;
