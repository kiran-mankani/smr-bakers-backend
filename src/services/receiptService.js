import crypto from "crypto";
import PDFDocument from "pdfkit";
import Order from "../models/Order.js";
import User from "../models/User.js";
import cloudinary from "../config/cloudinary.js";
import ApiError from "../utils/ApiError.js";
import { sendReceiptEmail } from "../utils/sendEmail.js";
import { ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS, USER_ROLES } from "../constants/index.js";

/* =====================================================================
   Order receipts.
   - A one-page PDF (pdfkit) is built from the order and stored on
     Cloudinary as a PRIVATE file; the order keeps its url + public id.
   - It is issued when the store learns about a real order: COD orders
     when placed, online orders when the payment succeeds. The customer
     and every admin get it by email (PDF attached).
   - Cancelling an order regenerates it with a "CANCELLED" stamp.
   - Downloads use short-lived signed links, only for the order's owner
     or an admin.
   ===================================================================== */

const NAVY = "#1F2A5C";
const GOLD = "#B8935A";
const INK = "#151B3B";
const MUTED = "#6B7088";
const LINE = "#E8E2D5";
const CREAM = "#FAF7F1";
const RED = "#DC2626";

const LINK_TTL_SECONDS = 10 * 60;

const rs = (n) => `Rs. ${Number(n || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
const when = (d) =>
  new Date(d).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" });
const label = (s = "") => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const METHOD = { [PAYMENT_METHODS.COD]: "Cash on delivery", [PAYMENT_METHODS.JAZZCASH]: "JazzCash", [PAYMENT_METHODS.EASYPAISA]: "Easypaisa" };

/* A receipt exists once the order is real: COD always, online once money arrived */
export const isReceiptAvailable = (order) =>
  order.payment.method === PAYMENT_METHODS.COD ||
  [PAYMENT_STATUS.PAID, PAYMENT_STATUS.REFUND_PENDING, PAYMENT_STATUS.REFUNDED].includes(order.payment.status);

/* ============================ PDF ============================ */

export const buildReceiptPdf = (order, customer) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true, info: { Title: `Receipt ${order.orderNumber}`, Author: "SMR Bakers" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = 48;
    const right = doc.page.width - 48;
    const width = right - left;
    const cancelled = order.orderStatus === ORDER_STATUS.CANCELLED;

    /* Header band */
    doc.rect(0, 0, doc.page.width, 104).fill(NAVY);
    doc.rect(0, 104, doc.page.width, 4).fill(GOLD);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(26).text("SMR Bakers", left, 32);
    doc.fillColor(GOLD).font("Helvetica-Bold").fontSize(9).text("BAKERS & SWEETS", left, 64, { characterSpacing: 2 });
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(18).text("RECEIPT", left, 34, { width, align: "right" });
    doc.fillColor("#F2E8D5").font("Helvetica").fontSize(10).text(`#${order.orderNumber}`, left, 58, { width, align: "right" });
    doc.text(when(order.createdAt), left, 72, { width, align: "right" });

    /* Three info columns */
    const colW = (width - 32) / 3;
    const infoTop = 132;
    const column = (x, title, lines) => {
      doc.fillColor(GOLD).font("Helvetica-Bold").fontSize(8).text(title.toUpperCase(), x, infoTop, { width: colW, characterSpacing: 1 });
      let y = infoTop + 14;
      lines.filter(Boolean).forEach((line, i) => {
        doc.fillColor(i === 0 ? INK : MUTED).font(i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(10);
        doc.text(line, x, y, { width: colW });
        y = doc.y + 2;
      });
      return y;
    };
    const a = order.shippingAddress;
    const bottoms = [
      column(left, "Billed to", [customer?.name || a.fullName, customer?.email, a.phone]),
      column(left + colW + 16, "Deliver to", [
        a.fullName,
        a.addressLine,
        [a.area, a.city].filter(Boolean).join(", "),
        [a.province, a.postalCode].filter(Boolean).join(" "),
        a.landmark ? `Near ${a.landmark}` : "",
      ]),
      column(left + 2 * (colW + 16), "Payment", [
        METHOD[order.payment.method] || label(order.payment.method),
        `Payment: ${label(order.payment.status)}`,
        `Order: ${label(order.orderStatus)}`,
        order.payment.transactionId ? `Txn: ${order.payment.transactionId}` : "",
      ]),
    ];

    /* Items table */
    let y = Math.max(...bottoms) + 20;
    const cols = [
      { key: "item", title: "Item", w: width - 250, align: "left" },
      { key: "qty", title: "Qty", w: 40, align: "right" },
      { key: "price", title: "Unit price", w: 80, align: "right" },
      { key: "disc", title: "Disc.", w: 50, align: "right" },
      { key: "amount", title: "Amount", w: 80, align: "right" },
    ];
    const drawRow = (cells, { header = false } = {}) => {
      let x = left + 10;
      const rowTop = y;
      let rowBottom = y;
      cols.forEach((c) => {
        doc.fillColor(header ? NAVY : INK).font(header ? "Helvetica-Bold" : "Helvetica").fontSize(header ? 9 : 10);
        doc.text(cells[c.key], x, rowTop + 8, { width: c.w - 10, align: c.align });
        rowBottom = Math.max(rowBottom, doc.y);
        x += c.w;
      });
      return rowBottom + 8;
    };

    doc.rect(left, y, width, 26).fill(CREAM);
    y = drawRow({ item: "Item", qty: "Qty", price: "Unit price", disc: "Disc.", amount: "Amount" }, { header: true });

    order.items.forEach((it) => {
      if (y > doc.page.height - 200) {
        doc.addPage();
        y = 48;
      }
      const unit = it.unitValue && it.unit ? ` (${it.unitValue} ${it.unit})` : "";
      y = drawRow({
        item: `${it.productName}${unit}`,
        qty: String(it.quantity),
        price: rs(it.price),
        disc: it.discount ? `${Math.round(it.discount)}%` : "-",
        amount: rs(it.subtotal),
      });
      doc.moveTo(left, y).lineTo(right, y).lineWidth(0.6).strokeColor(LINE).stroke();
    });

    /* Totals */
    y += 14;
    if (y > doc.page.height - 190) {
      doc.addPage();
      y = 48;
    }
    const totalsX = right - 230;
    const totalLine = (name, value, { bold = false, color = INK } = {}) => {
      doc.fillColor(bold ? INK : MUTED).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10).text(name, totalsX, y, { width: 130 });
      doc.fillColor(color).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10).text(value, totalsX + 130, y, { width: 100, align: "right" });
      y += bold ? 22 : 18;
    };
    totalLine("Subtotal", rs(order.subtotal));
    if (order.discount > 0) totalLine("Product discount", `- ${rs(order.discount)}`, { color: "#16A34A" });
    if (order.couponDiscount > 0) totalLine(`Coupon${order.couponCode ? ` (${order.couponCode})` : ""}`, `- ${rs(order.couponDiscount)}`, { color: "#16A34A" });
    totalLine("Delivery fee", order.deliveryFee > 0 ? rs(order.deliveryFee) : "Free");
    doc.moveTo(totalsX, y).lineTo(right, y).lineWidth(1).strokeColor(NAVY).stroke();
    y += 8;
    doc.rect(totalsX - 8, y - 4, right - totalsX + 8, 30).fill(NAVY);
    doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(13).text("Total", totalsX, y + 5, { width: 130 });
    doc.text(rs(order.total), totalsX + 130, y + 5, { width: 92, align: "right" });
    y += 44;

    const saved = (order.discount || 0) + (order.couponDiscount || 0);
    if (saved > 0) {
      doc.fillColor("#16A34A").font("Helvetica-Bold").fontSize(10).text(`You saved ${rs(saved)} on this order.`, left, y, { width, align: "right" });
      y += 18;
    }

    if (order.customerNote) {
      doc.fillColor(GOLD).font("Helvetica-Bold").fontSize(8).text("NOTE", left, y, { characterSpacing: 1 });
      doc.fillColor(INK).font("Helvetica").fontSize(10).text(order.customerNote, left, y + 12, { width: width - 250 });
    }

    /* Footer on every page */
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(pages.start + i);
      doc.page.margins.bottom = 0; // footer sits in the margin; don't let it start a new page
      const fy = doc.page.height - 70;
      doc.moveTo(left, fy).lineTo(right, fy).lineWidth(0.6).strokeColor(LINE).stroke();
      doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(10).text("Thank you for shopping with SMR Bakers.", left, fy + 12, { width, align: "center", lineBreak: false });
      doc.fillColor(MUTED).font("Helvetica").fontSize(8).text(`Receipt generated ${when(new Date())}`, left, fy + 28, { width, align: "center", lineBreak: false });
    }

    /* CANCELLED stamp across the first page */
    if (cancelled) {
      doc.switchToPage(pages.start);
      const cx = doc.page.width / 2;
      const cy = doc.page.height / 2;
      doc.save();
      doc.rotate(-24, { origin: [cx, cy] });
      doc.opacity(0.28);
      doc.font("Helvetica-Bold").fontSize(56);
      const stampW = doc.widthOfString("CANCELLED") + 56;
      doc.lineWidth(5).strokeColor(RED).roundedRect(cx - stampW / 2, cy - 44, stampW, 88, 14).stroke();
      doc.fillColor(RED).text("CANCELLED", cx - stampW / 2, cy - 22, { width: stampW, align: "center", lineBreak: false });
      doc.restore();
    }

    doc.end();
  });

/* ============================ Cloudinary ============================ */

const uploadPdf = (buffer, publicId) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { resource_type: "image", type: "private", format: "pdf", public_id: publicId, overwrite: true, invalidate: true },
      (error, result) => (error ? reject(error) : resolve(result))
    );
    stream.end(buffer);
  });

/* Short-lived signed link that downloads the private PDF */
const signedLink = (publicId) => {
  const expiresAt = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
  const url = cloudinary.utils.private_download_url(publicId, "pdf", {
    resource_type: "image",
    type: "private",
    expires_at: expiresAt,
    attachment: true,
  });
  return { url, expiresAt: new Date(expiresAt * 1000).toISOString() };
};

/* Build + upload (re-using the same Cloudinary file when it already exists) */
const generateReceipt = async (orderId) => {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  const customer = await User.findById(order.userId).select("name email");

  const buffer = await buildReceiptPdf(order, customer);
  const publicId =
    order.receipt?.publicId || `smr/receipts/${order.orderNumber}-${crypto.randomBytes(6).toString("hex")}`;
  const uploaded = await uploadPdf(buffer, publicId);

  const receipt = {
    url: uploaded.secure_url,
    publicId: uploaded.public_id,
    cancelled: order.orderStatus === ORDER_STATUS.CANCELLED,
    generatedAt: new Date(),
  };
  await Order.updateOne({ _id: order._id }, { $set: { receipt } });
  return { order, customer, buffer, receipt };
};

/* ============================ Lifecycle hooks ============================ */

/* New real order → receipt + emails to the customer and every admin */
const issueReceipt = async (orderId) => {
  const existing = await Order.findById(orderId).select("receipt");
  if (existing?.receipt?.publicId) return; // already issued (e.g. a repeated payment callback)

  const { order, customer, buffer } = await generateReceipt(orderId);
  const attachment = { filename: `SMR-Bakers-receipt-${order.orderNumber}.pdf`, content: buffer, contentType: "application/pdf" };

  const sends = [];
  if (customer?.email) sends.push(sendReceiptEmail({ to: customer.email, order, customerName: customer.name, forAdmin: false, attachment }));
  const admins = await User.find({ role: USER_ROLES.ADMIN, isActive: true }).select("email");
  admins.forEach((a) => a.email && sends.push(sendReceiptEmail({ to: a.email, order, customerName: customer?.name, forAdmin: true, attachment })));

  const results = await Promise.allSettled(sends);
  results.filter((r) => r.status === "rejected").forEach((r) => console.error("⚠️  Receipt email failed:", r.reason?.message));
};

/* Fire-and-forget so placing an order / confirming a payment never waits on it */
export const issueReceiptInBackground = (order) => {
  issueReceipt(order._id).catch((err) => console.error(`⚠️  Receipt for ${order.orderNumber} failed:`, err.message));
};

/* Cancelled order → same file regenerated with the CANCELLED stamp */
export const stampReceiptInBackground = (order) => {
  if (!order.receipt?.publicId) return;
  generateReceipt(order._id).catch((err) => console.error(`⚠️  Cancelled stamp for ${order.orderNumber} failed:`, err.message));
};

/* ============================ Download ============================ */

/* Returns a signed download link; builds the receipt first if it's missing.
   Pass `userId` for customers (only their own orders); omit it for admins. */
export const getReceiptLink = async (orderId, { userId } = {}) => {
  const filter = { _id: orderId, ...(userId ? { userId } : {}) };
  const order = await Order.findOne(filter).select("orderNumber payment orderStatus receipt");
  if (!order) throw new ApiError(404, "Order not found");
  if (!isReceiptAvailable(order)) {
    throw new ApiError(400, "The receipt will be ready once the payment is complete");
  }

  let publicId = order.receipt?.publicId;
  const stale = order.orderStatus === ORDER_STATUS.CANCELLED && !order.receipt?.cancelled;
  if (!publicId || stale) publicId = (await generateReceipt(order._id)).receipt.publicId;

  return { ...signedLink(publicId), orderNumber: order.orderNumber };
};
