import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import connectDB from "./config/db.js";
import userRoutes from "./routes/UserRoutes.js";
import listingRoutes from "./routes/ListingRoutes.js";
import bookingRoutes from "./routes/BookingRoutes.js";
import paymentRoutes from "./routes/PaymentRoutes.js";
import errorHandler from "./middleware/ErrorMiddleware.js";

dotenv.config();
export const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(express.json({ limit: "1mb" }));
app.use(cors());

// Health & Root Routes
app.get("/", (_req, res) => {
  res.send("ChillSpace Backend API is running...");
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "chillspace-backend" });
});

// Routes
app.use("/api/users", userRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/payments", paymentRoutes);

// 404 Fallback before error handler
app.use((req, res) => {
  res.status(404).json({ status: "fail", message: `Route not found: ${req.originalUrl}` });
});

// Error Handling Middleware
app.use(errorHandler);

/** Connect to MongoDB and begin listening for HTTP requests. */
export const startServer = async (port = PORT) => {
  await connectDB();
  return app.listen(port, () => console.log(`Server running on port ${port}`));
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
