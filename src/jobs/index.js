import { expireUnpaidOrders } from "../services/paymentService.js";

/* =====================================================================
   In-process scheduled jobs. Fine for a single server instance.
   If you scale to multiple instances, run these in only one of them
   (set RUN_JOBS=false on the others) or move them to a real queue.
   ===================================================================== */

const timers = [];

const every = (name, ms, fn) => {
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap runs
    running = true;
    try {
      const result = await fn();
      if (result?.cancelled) console.log(`⏱️  [${name}]`, result);
    } catch (err) {
      console.error(`❌ [${name}] job failed:`, err.message);
    } finally {
      running = false;
    }
  };
  timers.push(setInterval(tick, ms));
  setTimeout(tick, 15000).unref(); // first run shortly after boot
};

export const startJobs = () => {
  if (process.env.RUN_JOBS === "false") return;
  // Cancel unpaid JazzCash/Easypaisa orders and release their stock
  every("expire-unpaid-orders", 5 * 60 * 1000, expireUnpaidOrders);
  console.log("⏱️  Background jobs started");
};

export const stopJobs = () => timers.forEach(clearInterval);
