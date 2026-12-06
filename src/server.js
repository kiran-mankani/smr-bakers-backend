import env from "./config/env.js";
import "./config/firebase.js";
import mongoose from "mongoose";
import connectDB from "./config/db.js";
import app from "./app.js";
import { startJobs, stopJobs } from "./jobs/index.js";

await connectDB();

const server = app.listen(env.PORT, () => {
  console.log(`🚀 Server running in ${env.NODE_ENV} mode on port ${env.PORT}`);
});

startJobs();

/* Graceful shutdown — finish in-flight requests (e.g. an order being
   placed) before the process exits on deploy/restart */
const shutdown = (signal) => {
  console.log(`\n${signal} received — shutting down gracefully…`);
  stopJobs();
  server.close(async () => {
    await mongoose.connection.close();
    console.log("👋 Closed HTTP server and MongoDB connection");
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled promise rejection:", reason);
});
