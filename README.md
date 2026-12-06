# Mart Backend

Express 5 + MongoDB (Mongoose 9) API for a single-store grocery mart in Pakistan.
Payments: **Cash on Delivery**, **JazzCash**, **Easypaisa**. Push notifications: **Firebase Cloud Messaging**.

## Getting started

```bash
cp .env.example .env        # fill in values
npm install
npm run migrate:v2          # ONCE, if you have data from the old schema
npm run seed:admin          # creates/updates the admin from ADMIN_* env vars
npm run dev
```

| Script | What it does |
|---|---|
| `npm run dev` / `npm start` | Run the API (`src/server.js`) |
| `npm run migrate:v2` | One-time upgrade of existing users/products/orders to the new schema (idempotent) |
| `npm run seed:admin` | Create or reset the admin account |
| `npm run seed:products` | Insert demo categories/products |
| `npm run test:mail` | Verify Gmail SMTP credentials |

## Project structure

```
src/
  app.js              Express app (middleware, routes, errors)
  server.js           Boot: DB connect, listen, background jobs, graceful shutdown
  config/             env (validated), db, cloudinary, firebase
  constants/          roles, order/payment statuses, allowed status transitions
  models/             User, Product, Category, Cart, Order, Payment, Coupon,
                      Review, Wishlist, Notification, InventoryLog, RefreshToken
  routes/ controllers/ validators/
  services/
    orderService.js         checkout, my orders, cancel, reorder
    orderLifecycle.js       the ONLY place an order status changes (+ side effects)
    inventoryService.js     atomic stock reserve/release, adjustments, low stock
    pricingService.js       one pricing engine for cart and checkout
    paymentService.js       gateway orchestration, callbacks, unpaid-order expiry
    payments/jazzcash.js    JazzCash hosted checkout (HMAC-SHA256)
    payments/easypaisa.js   Easypay hosted checkout (AES) + inquiry API
    notificationService.js  in-app inbox + FCM push
    orderNotifications.js   copy for every order/payment notification
  jobs/               in-process scheduler (expire unpaid online orders)
  middleware/         auth, validation, sanitize (NoSQL injection), rate limits, errors
scripts/              seeds and migrations
```

## Key journeys

### Checkout & stock
1. Cart is priced from the DB on every read (`GET /cart` returns `issues` such as out-of-stock, plus delivery fee, coupon, `canCheckout`).
2. `POST /orders` re-prices, validates address / min order / COD limit / coupon, then **reserves stock atomically** (`stock >= qty` conditional `$inc`), so two customers can never buy the same last unit. Partial failures roll back.
3. Cancel / return / payment timeout release stock exactly once (`stockReleased` flag). Every movement is written to `InventoryLog`.

### Order status flow
```
pending → confirmed → packed → out_for_delivery → delivered → returned
   └──────────┴──────────┴──────────────┴─→ cancelled
```
- Customers can cancel while `pending`/`confirmed`.
- Online orders can't be confirmed until paid.
- COD orders are marked paid when delivered.
- Cancelling a paid order sets payment to `refund_pending`; admin marks `refunded` after returning the money.

### Online payment (JazzCash / Easypaisa)
1. `POST /orders` with `paymentMethod: "jazzcash" | "easypaisa"` → response includes `paymentRequest: { actionUrl, method, fields }`.
2. Frontend builds a hidden `<form method="POST" action={actionUrl}>` with `fields` as hidden inputs and submits it.
3. Gateway redirects back to `/api/v1/payments/<gateway>/callback`; the backend verifies (JazzCash: secure hash + amount; Easypaisa: server-side inquiry) and redirects the browser to `CLIENT_URL/payment/result?orderId=…&status=success|failed|pending`.
4. Result page polls `GET /payments/:orderId/status`. Failed? `POST /payments/:orderId/initiate` to retry.
5. Unpaid orders are auto-cancelled after `PAYMENT_TIMEOUT_MINUTES` (gateway is re-checked first, so a lost callback never cancels a paid order).

> Gateway field names/URLs follow the public merchant docs. **Confirm them against the integration guide you receive at onboarding and test on sandbox before going live.** `API_URL` must be a public HTTPS URL for callbacks to work.

### Notifications (Firebase)
- Frontend gets an FCM token (Firebase JS SDK `getToken`) and calls `POST /users/devices`.
- Every notification is stored in the in-app inbox (`/notifications`) and pushed to the user's devices. Dead tokens are cleaned automatically.
- Customer: order placed, confirmed, packed, out for delivery, delivered, cancelled, payment received/failed, refund processed, promotions.
- Admin: new order, customer cancellation, low/out-of-stock, late payment on cancelled order, payment amount mismatch.
- Users can opt out via `notificationPreferences` (`orderUpdates`, `promotions`).

## API reference (`/api/v1`)

🔓 public · 🔐 customer · 👑 admin

**Meta** — 🔓 `GET /health` · 🔓 `GET /config` (delivery fee, thresholds, payment methods)

**Auth** — 🔓 `POST /auth/signup` · `/verify-otp` (returns session) · `/login` · `/resend-otp` · `/forgot-password` · `/reset-password` · `/refresh` · `/logout` `{refreshToken, deviceToken}` · 🔐 `/logout-all`
Login/verify return `{ user, accessToken, refreshToken, token }` (`token` = `accessToken`, for older frontends).

**Users** 🔐 — `GET /users/me` · `PUT /users/profile` · `PUT /users/change-password` · `POST /users/avatar` (multipart `avatar`)
Addresses: `GET|POST /users/addresses` · `PUT|DELETE /users/addresses/:addressId` · `PATCH /users/addresses/:addressId/default`
Devices: `POST|DELETE /users/devices` `{ token, platform }`

**Categories** — 🔓 `GET /categories?parent=root|<id>&search&featured` · `GET /categories/tree` · `GET /categories/:idOrSlug` · 👑 `POST` · `PUT /:id` · `DELETE /:id`

**Products** — 🔓 `GET /products?search&category(id|slug)&brand&minPrice&maxPrice&inStock&featured&onSale&sort&page&limit`
sort: `newest|oldest|price_asc|price_desc|popular|rating|name|discount`
🔓 `GET /products/brands` · `GET /products/:idOrSlug` · `/related` · `/reviews` · 🔐 `POST /products/:id/reviews` · `PUT|DELETE /products/reviews/:reviewId`
👑 `POST /products` · `PUT /products/:id` · `DELETE /products/:id` (sold products are archived) · `POST /products/upload` (multipart `images`)

**Cart** 🔐 — `GET /cart` · `POST /cart` `{productId, quantity}` · `PUT /cart/items/:productId` · `DELETE /cart/items/:productId` · `DELETE /cart` · `POST /cart/merge` `{items}` (guest cart after login) · `POST|DELETE /cart/coupon`

**Wishlist** 🔐 — `GET /wishlist` · `POST|DELETE /wishlist/:productId`

**Orders** 🔐 — `GET /orders/checkout-summary` · `POST /orders` `{paymentMethod, addressId? | shippingAddress?, customerNote?}` · `GET /orders?status` · `GET /orders/:id` · `PATCH /orders/:id/cancel` `{reason}` · `POST /orders/:id/reorder`

**Payments** — 🔓 `GET /payments/methods` · 🔐 `POST /payments/:orderId/initiate` · `GET /payments/:orderId/status` · gateway callbacks (public, verified internally)

**Notifications** 🔐 — `GET /notifications?unread=true` · `PATCH /notifications/:id/read` · `PATCH /notifications/read-all` · `DELETE /notifications/:id`

**Admin** 👑 (`/admin/...`)
- `GET me` · `GET dashboard` · `GET reports/sales?from&to&groupBy=day|month`
- `GET users?search&role&status` · `GET users/:id` (with order stats) · `PATCH users/:id/block` `{blocked, reason}`
- `GET orders?status&paymentStatus&paymentMethod&from&to&search` · `GET orders/statistics` · `GET orders/:id` (incl. `allowedTransitions`, payment attempts) · `PUT orders/:id/status` `{status, note, cancelReason}` · `PUT orders/:id/payment` `{status: paid|refund_pending|refunded}` · `POST orders/:id/payment/recheck` · `PUT orders/:id/note` · `DELETE orders/:id` (cancelled/returned only)
- `GET inventory/low-stock` · `GET inventory/logs?productId` · `PATCH inventory/:productId/adjust` `{change, reason: restock|adjustment|damage, note}`
- `GET|POST coupons` · `GET|PUT|DELETE coupons/:id`
- `GET reviews` · `PATCH reviews/:id/visibility`
- `POST notifications/broadcast` `{title, body, image?, link?, audience: customers|all}`
- `POST jobs/expire-payments` (manual trigger)

## Deployment notes
- Runs as a long-lived Node process (VPS / Docker / PM2) — the payment-expiry job needs it. If you run several instances, set `RUN_JOBS=false` on all but one.
- Put it behind Nginx with HTTPS; `trust proxy` is enabled for correct client IPs and rate limiting.
- Rate limits: 600 req / 15 min per IP overall, 20 / 15 min on auth endpoints, 15 orders / hour per user.
