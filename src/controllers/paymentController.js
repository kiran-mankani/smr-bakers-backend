import asyncHandler from "../utils/asyncHandler.js";
import ApiResponse from "../utils/ApiResponse.js";
import * as paymentService from "../services/paymentService.js";

/* GET /payments/methods — which methods the checkout should show */
export const getMethods = asyncHandler(async (req, res) => {
  res.status(200).json(new ApiResponse(200, paymentService.getAvailablePaymentMethods(), "Payment methods"));
});

/* POST /payments/:orderId/initiate — start or retry an online payment */
export const initiate = asyncHandler(async (req, res) => {
  const data = await paymentService.initiatePayment(req.user._id, req.params.orderId);
  res.status(200).json(new ApiResponse(200, data, "Redirect the customer to the gateway"));
});

/* GET /payments/:orderId/status — polled by the payment result page */
export const status = asyncHandler(async (req, res) => {
  const data = await paymentService.getPaymentStatus(req.user._id, req.params.orderId);
  res.status(200).json(new ApiResponse(200, data, "Payment status"));
});

/* =====================================================================
   Gateway callbacks — hit by the customer's browser (redirect) or by
   the gateway's servers. They must never throw an error page at the
   customer, so failures redirect to the frontend result page.
   ===================================================================== */

export const jazzcashCallback = async (req, res) => {
  try {
    const url = await paymentService.handleJazzcashCallback({ ...req.body, ...req.query });
    res.redirect(303, url);
  } catch (err) {
    console.error("❌ JazzCash callback error:", err.message);
    res.redirect(303, paymentService.frontendResultUrl(req.body?.ppmpf_1, "failed"));
  }
};

export const easypaisaCallback = async (req, res) => {
  try {
    const result = await paymentService.handleEasypaisaCallback({ ...req.query, ...req.body });
    if (result.html) return res.status(200).type("html").send(result.html);
    res.redirect(303, result.redirect);
  } catch (err) {
    console.error("❌ Easypaisa callback error:", err.message);
    res.redirect(303, paymentService.frontendResultUrl("", "failed"));
  }
};

export const easypaisaIpn = asyncHandler(async (req, res) => {
  const data = await paymentService.handleEasypaisaIpn({ ...req.query, ...req.body });
  res.status(200).json(data);
});
