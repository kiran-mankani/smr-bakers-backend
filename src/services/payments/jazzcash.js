import crypto from "crypto";
import env from "../../config/env.js";
import { safeEqual } from "../../utils/helpers.js";

/* =====================================================================
   JazzCash — Hosted Checkout ("Page Redirection", API v1.1)

   Flow:
   1. Backend builds the signed form fields  → buildCheckoutRequest()
   2. Frontend auto-submits them (HTML form POST) to `actionUrl`
   3. Customer pays on JazzCash; JazzCash POSTs the result back to
      pp_ReturnURL (our /payments/jazzcash/callback)
   4. We verify pp_SecureHash + amount → parseCallback()
   5. Status inquiry API is used by the expiry job before cancelling
      an order, so a late success is never lost → inquire()

   ⚠️  Field names / URLs follow JazzCash's v1.1 merchant docs. Confirm
   them against the integration guide you receive at onboarding and
   test end-to-end on the sandbox before switching JAZZCASH_SANDBOX=false.
   ===================================================================== */

const URLS = {
  sandbox: {
    checkout: "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/",
    inquiry: "https://sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire",
  },
  live: {
    checkout: "https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/",
    inquiry: "https://payments.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire",
  },
};

const cfg = () => env.JAZZCASH;
const urls = () => (cfg().sandbox ? URLS.sandbox : URLS.live);

export const isConfigured = () => {
  const c = cfg();
  return Boolean(c.enabled && c.merchantId && c.password && c.integritySalt);
};

/* yyyyMMddHHmmss in Pakistan time (UTC+5, no DST) */
const pkTimestamp = (date = new Date()) => {
  const d = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(
    d.getUTCMinutes()
  )}${p(d.getUTCSeconds())}`;
};

/* Unique per attempt, max 20 chars: T + 14-digit timestamp + 5 random */
export const generateRef = () => `T${pkTimestamp()}${crypto.randomInt(10000, 100000)}`;

/* HMAC-SHA256 over: salt & value1 & value2 ... (pp_* fields sorted by
   key, empty values skipped, pp_SecureHash excluded) */
export const computeSecureHash = (fields) => {
  const values = Object.keys(fields)
    .filter((k) => /^pp(mpf)?_/i.test(k) && k !== "pp_SecureHash")
    .sort()
    .map((k) => fields[k])
    .filter((v) => v !== undefined && v !== null && String(v) !== "");
  const message = [cfg().integritySalt, ...values].join("&");
  return crypto.createHmac("sha256", cfg().integritySalt).update(message).digest("hex").toUpperCase();
};

export const buildCheckoutRequest = ({ ref, amount, orderNumber, description, expiresAt, returnUrl, orderId }) => {
  const c = cfg();
  const fields = {
    pp_Version: "1.1",
    pp_TxnType: "MWALLET",
    pp_Language: "EN",
    pp_MerchantID: c.merchantId,
    pp_SubMerchantID: "",
    pp_Password: c.password,
    pp_BankID: "",
    pp_ProductID: "",
    pp_TxnRefNo: ref,
    pp_Amount: String(Math.round(amount * 100)), // paisa
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: pkTimestamp(),
    pp_BillReference: orderNumber.replace(/[^A-Za-z0-9]/g, "").slice(0, 20),
    pp_Description: (description || `Order ${orderNumber}`).slice(0, 100),
    pp_TxnExpiryDateTime: pkTimestamp(expiresAt),
    pp_ReturnURL: returnUrl,
    ppmpf_1: String(orderId),
    ppmpf_2: "",
    ppmpf_3: "",
    ppmpf_4: "",
    ppmpf_5: "",
  };
  fields.pp_SecureHash = computeSecureHash(fields);
  return { actionUrl: urls().checkout, method: "POST", fields };
};

/* Response codes: 000 = success, 124/157 = pending (voucher / awaiting
   customer action), anything else = failed */
const mapCode = (code) => {
  if (code === "000" || code === "121") return "paid";
  if (code === "124" || code === "157") return "pending";
  return "failed";
};

export const parseCallback = (body = {}) => {
  const received = body.pp_SecureHash || "";
  const valid = Boolean(received) && safeEqual(computeSecureHash(body), String(received).toUpperCase());

  const { pp_Password, pp_SecureHash, ...safeRaw } = body; // never persist secrets
  return {
    valid,
    ref: body.pp_TxnRefNo,
    status: mapCode(body.pp_ResponseCode),
    amount: Number(body.pp_Amount || 0) / 100,
    transactionId: body.pp_RetreivalReferenceNo || body.pp_TxnRefNo || null,
    responseCode: body.pp_ResponseCode || "",
    responseMessage: body.pp_ResponseMessage || "",
    raw: safeRaw,
  };
};

/* Server-to-server status check */
export const inquire = async (ref) => {
  const c = cfg();
  const fields = {
    pp_TxnRefNo: ref,
    pp_MerchantID: c.merchantId,
    pp_Password: c.password,
    pp_Version: "1.1",
  };
  fields.pp_SecureHash = computeSecureHash(fields);

  const res = await fetch(urls().inquiry, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();

  // pp_ResponseCode = inquiry itself; pp_PaymentResponseCode = the payment
  const paymentCode = data.pp_PaymentResponseCode || data.pp_ResponseCode;
  const { pp_Password, pp_SecureHash, ...safeRaw } = data;
  return {
    status: data.pp_ResponseCode === "000" ? mapCode(paymentCode) : "pending",
    transactionId: data.pp_RetreivalReferenceNo || null,
    amount: data.pp_Amount ? Number(data.pp_Amount) / 100 : undefined,
    raw: safeRaw,
  };
};
