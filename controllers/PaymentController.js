import crypto from 'crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import Booking from '../models/Booking.js';
import Payment from '../models/Payment.js';

dotenv.config();

export const canUserPayForBooking = (bookingRecord, user) => {
    if (!bookingRecord || !user) return false;
    if (user.role === 'admin') return true;
    const requesterId = user.id ?? user._id;
    return Boolean(requesterId && bookingRecord.user?.toString() === String(requesterId));
};

let razorpayClient = null;

const getRazorpayClient = () => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
        throw new Error('Payment gateway credentials are not configured');
    }
    if (!razorpayClient) {
        razorpayClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
    }
    return razorpayClient;
};

export const verifyPaymentSignature = (orderId, paymentId, signature, secret) => {
    if (
        typeof orderId !== 'string' || !orderId ||
        typeof paymentId !== 'string' || !paymentId ||
        typeof signature !== 'string' || !signature ||
        typeof secret !== 'string' || !secret
    ) {
        return false;
    }

    const expectedHex = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'utf8');
    const providedBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== providedBuf.length) {
        return false;
    }

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
};

export const createOrder = async (req, res) => {
    try {
        const { amount, currency = 'INR' } = req.body ?? {};
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ message: 'amount must be a positive number' });
        }

        const amountInPaise = Math.round(numericAmount * 100);
        if (amountInPaise <= 0) {
            return res.status(400).json({ message: 'amount must be at least 1 paisa' });
        }

        const normalizedCurrency =
            typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'INR';

        const client = getRazorpayClient();
        const order = await client.orders.create({
            amount: amountInPaise,
            currency: normalizedCurrency,
            receipt: `receipt_${Date.now()}`,
        });

        return res.json(order);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const verifyPayment = async (req, res) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const {
            razorpay_payment_id,
            razorpay_order_id,
            razorpay_signature,
            booking,
            bookingId,
            amount,
            currency = 'INR',
        } = req.body ?? {};

        const targetBooking = booking ?? bookingId;
        if (!mongoose.Types.ObjectId.isValid(targetBooking)) {
            return res.status(400).json({ message: 'Valid booking ID is required' });
        }

        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ message: 'amount must be a positive number' });
        }

        const secret = process.env.RAZORPAY_KEY_SECRET;
        if (!secret) {
            return res.status(500).json({ message: 'Payment gateway secret is not configured' });
        }

        const bookingRecord = await Booking.findById(targetBooking);
        if (!bookingRecord) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        if (!canUserPayForBooking(bookingRecord, req.user)) {
            return res.status(403).json({ message: 'Not authorized to pay for this booking' });
        }

        if (bookingRecord.status === 'cancelled') {
            return res.status(400).json({ message: 'Cannot pay for a cancelled booking' });
        }

        if (!verifyPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, secret)) {
            return res.status(400).json({ message: 'Invalid payment signature' });
        }

        const existingPayment = await Payment.findOne({
            razorpayOrderId: razorpay_order_id,
            status: 'completed',
        });
        if (existingPayment) {
            return res.json(existingPayment);
        }

        const normalizedCurrency =
            typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'INR';

        const payment = await Payment.create({
            user: req.user.id,
            booking: targetBooking,
            amount: numericAmount,
            currency: normalizedCurrency,
            razorpayPaymentId: razorpay_payment_id,
            razorpayOrderId: razorpay_order_id,
            razorpaySignature: razorpay_signature,
            status: 'completed',
        });

        if (bookingRecord.status === 'pending') {
            bookingRecord.status = 'confirmed';
            await bookingRecord.save();
        }

        return res.json(payment);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getPaymentHistory = async (req, res) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const payments = await Payment.find({ user: req.user.id })
            .populate('booking')
            .sort({ createdAt: -1 });
        return res.json(payments);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
