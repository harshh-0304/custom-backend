import crypto from 'crypto';
import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import Booking from '../models/Booking.js';
import Payment from '../models/Payment.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

let razorpayClient = null;

export const canUserPayForBooking = (bookingRecord, user) => {
    if (!bookingRecord || !user) return false;
    if (user.role === 'admin') return true;
    const requesterId = user.id ?? user._id;
    return Boolean(requesterId && bookingRecord.user?.toString() === String(requesterId));
};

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

const normalizeCurrencyCode = (currency) => {
    const code = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'INR';
    return /^[A-Z]{3}$/.test(code) ? code : null;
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

export const createOrder = async (req, res, next) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const { booking, bookingId, amount, currency = 'INR' } = req.body ?? {};
        const targetBooking = booking ?? bookingId;
        let numericAmount;

        if (targetBooking !== undefined && targetBooking !== null && targetBooking !== '') {
            if (!mongoose.Types.ObjectId.isValid(targetBooking)) {
                return res.status(400).json({ message: 'Invalid booking ID' });
            }
            const bookingRecord = await Booking.findById(targetBooking);
            if (!bookingRecord) {
                return res.status(404).json({ message: 'Booking not found' });
            }
            if (!canUserPayForBooking(bookingRecord, req.user)) {
                return res.status(403).json({ message: 'Not authorized to pay for this booking' });
            }
            if (bookingRecord.status === 'cancelled') {
                return res.status(400).json({ message: 'Cannot create payment order for a cancelled booking' });
            }
            if (bookingRecord.status === 'confirmed') {
                return res.status(400).json({ message: 'Booking is already paid and confirmed' });
            }
            numericAmount = Number(bookingRecord.totalAmount);
        } else {
            numericAmount = Number(amount);
        }

        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ message: 'amount must be a positive number' });
        }

        const amountInPaise = Math.round(numericAmount * 100);
        if (amountInPaise <= 0) {
            return res.status(400).json({ message: 'amount must be at least 1 paisa' });
        }

        const normalizedCurrency = normalizeCurrencyCode(currency);
        if (!normalizedCurrency) {
            return res.status(400).json({ message: 'currency must be a 3-letter ISO code' });
        }

        const client = getRazorpayClient();
        const order = await client.orders.create({
            amount: amountInPaise,
            currency: normalizedCurrency,
            receipt: `rcpt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            ...(targetBooking ? { notes: { bookingId: String(targetBooking), userId: String(req.user.id) } } : {}),
        });

        return res.json(order);
    } catch (error) {
        return next(error);
    }
};

export const verifyPayment = async (req, res, next) => {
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

        const expectedAmount = Number(bookingRecord.totalAmount);
        if (amount !== undefined && amount !== null && amount !== '') {
            const providedAmount = Number(amount);
            if (!Number.isFinite(providedAmount) || Math.abs(providedAmount - expectedAmount) >= 0.01) {
                return res.status(400).json({ message: 'Payment amount does not match booking total' });
            }
        }

        if (!verifyPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, secret)) {
            return res.status(400).json({ message: 'Invalid payment signature' });
        }

        const existingPayment = await Payment.findOne({ razorpayOrderId: razorpay_order_id });
        if (existingPayment) {
            const sameOwner = existingPayment.user?.toString() === String(req.user.id);
            const sameBooking = existingPayment.booking?.toString() === String(targetBooking);
            if (!sameOwner || !sameBooking) {
                return res.status(403).json({ message: 'Payment order does not belong to this booking' });
            }
            if (existingPayment.status === 'completed') {
                return res.json(existingPayment);
            }
            return res.status(409).json({ message: `Payment order is already ${existingPayment.status}` });
        }

        if (bookingRecord.status === 'confirmed') {
            return res.status(400).json({ message: 'Booking is already paid and confirmed' });
        }

        const normalizedCurrency = normalizeCurrencyCode(currency);
        if (!normalizedCurrency) {
            return res.status(400).json({ message: 'currency must be a 3-letter ISO code' });
        }

        const payment = await Payment.create({
            user: req.user.id,
            booking: targetBooking,
            amount: expectedAmount,
            currency: normalizedCurrency,
            razorpayPaymentId: razorpay_payment_id,
            razorpayOrderId: razorpay_order_id,
            razorpaySignature: razorpay_signature,
            status: 'completed',
        });

        await Booking.findOneAndUpdate(
            { _id: targetBooking, status: 'pending' },
            { $set: { status: 'confirmed' } }
        );

        return res.json(payment);
    } catch (error) {
        return next(error);
    }
};

export const getPaymentHistory = async (req, res, next) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const rawPage = Number.parseInt(String(req.query?.page ?? '1'), 10);
        const rawLimit = Number.parseInt(String(req.query?.limit ?? DEFAULT_LIMIT), 10);
        const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
        const limit =
            Number.isFinite(rawLimit) && rawLimit > 0
                ? Math.min(rawLimit, MAX_LIMIT)
                : DEFAULT_LIMIT;

        const payments = await Payment.find({ user: req.user.id })
            .populate('booking')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);
        return res.json(payments);
    } catch (error) {
        return next(error);
    }
};
