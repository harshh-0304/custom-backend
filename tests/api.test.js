import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';

import { app } from '../server.js';
import { extractToken, authorizeRoles } from '../middleware/AuthMiddleware.js';
import errorHandler, { AppError } from '../middleware/ErrorMiddleware.js';
import { sanitizeUser } from '../controllers/UserController.js';
import { canModifyListing } from '../controllers/ListingController.js';
import { validateBookingInput } from '../controllers/BookingController.js';
import { verifyPaymentSignature } from '../controllers/PaymentController.js';

const createMockRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    return res;
};

test('extractToken reads Bearer header and falls back to cookie', () => {
    assert.equal(
        extractToken({ headers: { authorization: 'Bearer abc.def.ghi' } }),
        'abc.def.ghi'
    );
    assert.equal(
        extractToken({ headers: {}, cookies: { token: 'cookie-jwt' } }),
        'cookie-jwt'
    );
    assert.equal(extractToken({ headers: { authorization: 'Basic xyz' } }), null);
});

test('authorizeRoles allows permitted roles and rejects others', () => {
    let nextCalled = false;
    const middleware = authorizeRoles('host', 'admin');

    const resAllowed = createMockRes();
    middleware({ user: { role: 'host' } }, resAllowed, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, true);

    const resDenied = createMockRes();
    nextCalled = false;
    middleware({ user: { role: 'user' } }, resDenied, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(resDenied.statusCode, 403);
});

test('errorHandler normalizes AppError, CastError, duplicate keys, and ValidationError', () => {
    const resApp = createMockRes();
    errorHandler(new AppError('Missing item', 404), {}, resApp, () => {});
    assert.equal(resApp.statusCode, 404);
    assert.equal(resApp.body.status, 'fail');

    const resCast = createMockRes();
    errorHandler({ name: 'CastError', path: 'listingId' }, {}, resCast, () => {});
    assert.equal(resCast.statusCode, 400);
    assert.match(resCast.body.message, /listingId/);

    const resDup = createMockRes();
    errorHandler({ code: 11000, keyValue: { email: 'a@b.com' } }, {}, resDup, () => {});
    assert.equal(resDup.statusCode, 409);
    assert.match(resDup.body.message, /email/);

    const resVal = createMockRes();
    errorHandler(
        { name: 'ValidationError', errors: { title: { message: 'Title required' } } },
        {},
        resVal,
        () => {}
    );
    assert.equal(resVal.statusCode, 400);
    assert.equal(resVal.body.message, 'Title required');
});

test('sanitizeUser omits password and version key', () => {
    const safe = sanitizeUser({
        _id: '507f1f77bcf86cd799439011',
        name: 'Harsh',
        email: 'harsh@example.com',
        password: '$2a$10$hashedpassword',
        role: 'host',
        __v: 0,
    });
    assert.equal('password' in safe, false);
    assert.equal('__v' in safe, false);
    assert.equal(safe.email, 'harsh@example.com');
});

test('canModifyListing prevents IDOR edits while allowing host and admin', () => {
    const hostId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const listing = { host: hostId };

    assert.equal(canModifyListing(listing, { id: hostId.toString(), role: 'user' }), true);
    assert.equal(canModifyListing(listing, { id: otherId.toString(), role: 'user' }), false);
    assert.equal(canModifyListing(listing, { id: otherId.toString(), role: 'admin' }), true);
});

test('validateBookingInput enforces ObjectId, date ordering, and positive amount', () => {
    const validId = new mongoose.Types.ObjectId().toString();

    assert.match(
        validateBookingInput({
            listing: 'bad-id',
            checkIn: '2026-12-10',
            checkOut: '2026-12-12',
            totalAmount: 200,
        }).error,
        /Invalid listing ID/
    );

    assert.match(
        validateBookingInput({
            listing: validId,
            checkIn: '2026-12-12',
            checkOut: '2026-12-10',
            totalAmount: 200,
        }).error,
        /checkOut date must be after checkIn date/
    );

    assert.match(
        validateBookingInput({
            listing: validId,
            checkIn: '2026-12-10',
            checkOut: '2026-12-12',
            totalAmount: -10,
        }).error,
        /positive number/
    );

    const valid = validateBookingInput({
        listing: validId,
        checkIn: '2026-12-10',
        checkOut: '2026-12-12',
        totalAmount: 450,
    });
    assert.equal(valid.error, undefined);
    assert.equal(valid.data.totalAmount, 450);
});

test('verifyPaymentSignature uses HMAC-SHA256 safely across valid and invalid inputs', () => {
    const secret = 'rzp_test_secret_123';
    const orderId = 'order_123';
    const paymentId = 'pay_456';
    const validSig = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

    assert.equal(verifyPaymentSignature(orderId, paymentId, validSig, secret), true);
    assert.equal(verifyPaymentSignature(orderId, paymentId, 'wrong', secret), false);
    assert.equal(verifyPaymentSignature(orderId, paymentId, '0'.repeat(validSig.length), secret), false);
    assert.equal(verifyPaymentSignature('', paymentId, validSig, secret), false);
});

test('Express app serves /api/health and returns JSON 404 before error handler', async () => {
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });

    try {
        const { port } = server.address();
        const base = `http://127.0.0.1:${port}`;

        const healthRes = await fetch(`${base}/api/health`);
        assert.equal(healthRes.status, 200);
        const healthBody = await healthRes.json();
        assert.equal(healthBody.status, 'ok');

        const rootRes = await fetch(`${base}/`);
        assert.equal(rootRes.status, 200);
        assert.match(await rootRes.text(), /ChillSpace Backend API is running/);

        const notFoundRes = await fetch(`${base}/api/does-not-exist`);
        assert.equal(notFoundRes.status, 404);
        const notFoundBody = await notFoundRes.json();
        assert.equal(notFoundBody.status, 'fail');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
