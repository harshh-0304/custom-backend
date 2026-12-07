import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "path";
import { fileURLToPath } from "url";
import connectDB, { disconnectDB } from "./config/db.js";
import userRoutes from "./routes/UserRoutes.js";
import listingRoutes from "./routes/ListingRoutes.js";
import bookingRoutes from "./routes/BookingRoutes.js";
import paymentRoutes from "./routes/PaymentRoutes.js";
import errorHandler from "./middleware/ErrorMiddleware.js";

dotenv.config();
export const app = express();
const PORT = process.env.PORT || 5000;
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions =
  allowedOrigins.length > 0
    ? { origin: allowedOrigins }
    : process.env.NODE_ENV === "production"
      ? { origin: false }
      : {};

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});
app.use(express.json({ limit: "1mb" }));
app.use(cors(corsOptions));

app.get("/", (_req, res) => {
  res.send("ChillSpace Backend API is running...");
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "chillspace-backend" });
});

app.get("/api/ready", (_req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  const jwtConfigured = Boolean(process.env.JWT_SECRET?.trim());
  const ready = dbConnected && jwtConfigured;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    database: dbConnected ? "connected" : "disconnected",
    jwtConfigured,
  });
});

app.use("/api/users", userRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/payments", paymentRoutes);

app.use((req, res) => {
  res.status(404).json({ status: "fail", message: `Route not found: ${req.originalUrl}` });
});

app.use(errorHandler);

export const startServer = async (port = PORT) => {
  await connectDB();
  const server = app.listen(port, () => console.log(`Server running on port ${port}`));

  const shutdown = async () => {
    server.close(async () => {
      let exitCode = 0;
      try {
        await disconnectDB();
      } catch (err) {
        console.error("Error during MongoDB disconnect:", err);
        exitCode = 1;
      } finally {
        process.exit(exitCode);
      }
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
};

const isMainModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}

export default app;
