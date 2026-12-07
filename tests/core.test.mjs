import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import mongoose from "mongoose";
import { calculateBookingNights, validateBookingInput } from "../controllers/BookingController.js";
import { canModifyListing, validateListingPayload } from "../controllers/ListingController.js";
import { canUserPayForBooking, verifyPaymentSignature } from "../controllers/PaymentController.js";
import { sanitizeUser } from "../controllers/UserController.js";
import { extractToken } from "../middleware/AuthMiddleware.js";

test("calculateBookingNights enforces minimum one night", () => {
  const sameDay = new Date("2026-12-10T10:00:00Z");
  assert.equal(calculateBookingNights(sameDay, sameDay), 1);

  const checkIn = new Date("2026-12-10T00:00:00Z");
  const checkOut = new Date("2026-12-13T00:00:00Z");
  assert.equal(calculateBookingNights(checkIn, checkOut), 3);
});

test("validateBookingInput validates listing ID and date order", () => {
  assert.ok(validateBookingInput({ listing: "invalid" }).error);

  const id = new mongoose.Types.ObjectId().toString();
  const futureIn = new Date(Date.now() + 2 * 86400_000).toISOString();
  const futureOut = new Date(Date.now() + 5 * 86400_000).toISOString();
  assert.ok(validateBookingInput({ listing: id, checkIn: futureOut, checkOut: futureIn }).error);

  const valid = validateBookingInput({ listing: id, checkIn: futureIn, checkOut: futureOut });
  assert.equal(valid.error, undefined);
  assert.equal(valid.data.listing, id);
});

test("canModifyListing and validateListingPayload enforce ownership and schema", () => {
  assert.equal(canModifyListing({ host: "u1" }, { id: "u1", role: "user" }), true);
  assert.equal(canModifyListing({ host: "u1" }, { id: "u2", role: "admin" }), true);
  assert.equal(canModifyListing({ host: "u1" }, { id: "u2", role: "user" }), false);

  assert.ok(validateListingPayload({ title: "", pricePerNight: 100 }).error);
  const parsed = validateListingPayload({
    title: " Villa ",
    description: " Beachfront ",
    location: " Goa ",
    pricePerNight: "2500",
  });
  assert.equal(parsed.data.title, "Villa");
  assert.equal(parsed.data.pricePerNight, 2500);
});

test("payment verification and ownership guards work securely", () => {
  assert.equal(canUserPayForBooking({ user: "u1" }, { id: "u1", role: "user" }), true);
  assert.equal(canUserPayForBooking({ user: "u1" }, { id: "u2", role: "user" }), false);

  const orderId = "order_123";
  const paymentId = "pay_456";
  const secret = "test_secret";
  const sig = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");

  assert.equal(verifyPaymentSignature(orderId, paymentId, sig, secret), true);
  assert.equal(verifyPaymentSignature(orderId, paymentId, "bad_sig", secret), false);
});

test("sanitizeUser strips password and extractToken reads bearer or cookie", () => {
  const cleaned = sanitizeUser({ _id: "1", name: "Harsh", password: "secret", __v: 0 });
  assert.deepEqual(cleaned, { _id: "1", name: "Harsh" });

  assert.equal(extractToken({ headers: { authorization: "Bearer abc.def" } }), "abc.def");
  assert.equal(extractToken({ headers: { cookie: "foo=1; token=xyz%2E123" } }), "xyz.123");
  assert.equal(extractToken({ headers: {} }), null);
});
