import crypto from "crypto";
import env from "../../config/env.js";

/* =====================================================================
   Easypaisa — Easypay Hosted Checkout

   Flow:
   1. Backend builds form fields + AES-encrypted merchantHashedReq
      → buildCheckoutRequest()
   2. Frontend auto-submits them (HTML form POST) to Index.jsf
   3. Easypay redirects the browser to postBackURL with ?auth_token=…
      → we must POST auth_token back to Confirm.jsf → confirmForm()
   4. Easypay redirects again to postBackURL with ?status&orderRefNumber
   5. That redirect is NOT signed, so the result is always verified with
      the server-to-server Inquire Transaction API → inquire()

   ⚠️  Confirm field names/URLs against the Easypay integration guide you
   get from Telenor Microfinance Bank at onboarding, and test on the
   staging environment before setting EASYPAISA_SANDBOX=false.
   ===================================================================== */

const URLS = {
  sandbox: {
    checkout: "https://easypaystg.easypaisa.com.pk/easypay/Index.jsf",
    confirm: "https://easypaystg.easypaisa.com.pk/easypay/Confirm.jsf",
    inquiry: "https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction",
  },
  live: {
    checkout: "https://easypay.easypaisa.com.pk/easypay/Index.jsf",
    confirm: "https://easypay.easypaisa.com.pk/easypay/Confirm.jsf",
    inquiry: "https://easypay.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction",
  },
};

const cfg = () => env.EASYPAISA;
const urls = () => (cfg().sandbox ? URLS.sandbox : URLS.live);

export const isConfigured = () => {
  const c = cfg();
  return Boolean(c.enabled && c.storeId && c.hashKey && c.username && c.password && c.accountNum);
};

/* "YYYYMMDD HHMMSS" in Pakistan time */
const pkExpiry = (date) => {
  const d = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}${p(
    d.getUTCMinutes()
  )}${p(d.getUTCSeconds())}`;
};

export const generateRef = () => `E${Date.now()}${crypto.randomInt(100, 1000)}`;

/* AES-128-ECB (PKCS5) of the alphabetically-sorted query string, base64 */
const hashRequest = (params) => {
  const plain = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== "" && params[k] !== undefined)
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  const key = Buffer.from(cfg().hashKey, "utf8");
  const cipher = crypto.createCipheriv(`aes-${key.length * 8}-ecb`, key, null);
  return Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]).toString("base64");
};

export const buildCheckoutRequest = ({ ref, amount, expiresAt, returnUrl, email, phone }) => {
  const params = {
    amount: Number(amount).toFixed(1),
    autoRedirect: "1",
    emailAddr: email || "",
    expiryDate: pkExpiry(expiresAt),
    mobileNum: (phone || "").replace(/\D/g, "").replace(/^92/, "0").slice(0, 11),
    orderRefNum: ref,
    paymentMethod: "MA_PAYMENT_METHOD", // mobile account; Easypay page lets customer switch
    postBackURL: returnUrl,
    storeId: cfg().storeId,
  };
  return {
    actionUrl: urls().checkout,
    method: "POST",
    fields: { ...params, merchantHashedReq: hashRequest(params) },
  };
};

/* Step 3: self-submitting page that forwards auth_token to Confirm.jsf */
export const confirmForm = (authToken, postBackURL) => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Redirecting…</title></head>
<body onload="document.forms[0].submit()">
<p style="font-family:sans-serif;text-align:center;margin-top:40px">Redirecting to Easypaisa…</p>
<form method="POST" action="${esc(urls().confirm)}">
<input type="hidden" name="auth_token" value="${esc(authToken)}"/>
<input type="hidden" name="postBackURL" value="${esc(postBackURL)}"/>
<noscript><button type="submit">Continue</button></noscript>
</form></body></html>`;
};

/* Server-to-server status check — the only trusted source of truth */
export const inquire = async (ref) => {
  const c = cfg();
  const res = await fetch(urls().inquiry, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Credentials: Buffer.from(`${c.username}:${c.password}`).toString("base64"),
    },
    body: JSON.stringify({ orderId: ref, storeId: c.storeId, accountNum: c.accountNum }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();

  const txStatus = String(data.transactionStatus || "").toUpperCase();
  let status = "pending";
  if (data.responseCode === "0000" && txStatus === "PAID") status = "paid";
  else if (["FAILED", "REVERSED", "EXPIRED", "DROPPED"].includes(txStatus)) status = "failed";

  return {
    status,
    transactionId: data.transactionId || null,
    amount: data.transactionAmount !== undefined ? Number(data.transactionAmount) : undefined,
    responseCode: data.responseCode || "",
    responseMessage: data.responseDesc || txStatus,
    raw: data,
  };
};
