import express from "express";
import cors from "cors";
import morgan from "morgan";
import helmet from "helmet";
import cookieParser from "cookie-parser";

import env from "./config/env.js";
import routes from "./routes/index.js";
import notFound from "./middleware/notFoundMiddleware.js";
import errorHandler from "./middleware/errorMiddleware.js";
import sanitize from "./middleware/sanitizeMiddleware.js";
import { apiLimiter } from "./middleware/rateLimitMiddleware.js";
import ApiError from "./utils/ApiError.js";

const app = express();

// Behind Nginx / a load balancer: trust X-Forwarded-For so req.ip and
// rate limiting see the real client IP
app.set("trust proxy", 1);
app.disable("x-powered-by");

/* ============================ Security ============================ */
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

/* ============================ CORS ============================ */
const corsMiddleware = cors({
  origin: (origin, cb) => {
    // Dev: Expo web may be opened via localhost or a changing LAN IP, so allow any origin
    if (!origin || !env.isProd || env.CLIENT_URLS.includes(origin)) return cb(null, true);
    return cb(new ApiError(403, `CORS blocked: ${origin}`));
  },
  credentials: true,
});

/* Payment gateways POST back from their own domains (browser redirect),
   so CORS must not block those callback routes. */
app.use((req, res, next) => (req.path.startsWith("/api/v1/payments/") && req.path.includes("/callback") ? next() : corsMiddleware(req, res, next)));

/* ============================ Body parsers ============================ */
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" })); // JazzCash posts form-encoded
app.use(cookieParser());
app.use(sanitize);

/* ============================ Logging ============================ */
app.use(morgan(env.isProd ? "combined" : "dev"));

/* ============================ Routes ============================ */
app.get("/", (req, res) => {
  res.json({ success: true, message: `${env.STORE_NAME} API is running`, api: "/api/v1" });
});

app.use("/api/v1", apiLimiter, routes);

/* ============================ Errors ============================ */
app.use(notFound);
app.use(errorHandler);

export default app;
