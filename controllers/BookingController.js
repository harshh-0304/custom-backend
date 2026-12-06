import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Listing from '../models/Listing.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export const calculateBookingNights = (checkInDate, checkOutDate) => {
    const diffMs = checkOutDate.getTime() - checkInDate.getTime();
    return Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
};

export const validateBookingInput = ({ listing, checkIn, checkOut }) => {
    if (!mongoose.Types.ObjectId.isValid(listing)) {
        return { error: 'Invalid listing ID' };
    }

    const checkInDate = new Date(checkIn);
    const checkOutDate = new Date(checkOut);
    if (Number.isNaN(checkInDate.getTime()) || Number.isNaN(checkOutDate.getTime())) {
        return { error: 'Valid checkIn and checkOut dates are required' };
    }
    if (checkInDate.getTime() < Date.now() - MS_PER_DAY) {
        return { error: 'checkIn date cannot be in the past' };
    }
    if (checkOutDate <= checkInDate) {
        return { error: 'checkOut date must be after checkIn date' };
    }

    return {
        data: {
            listing,
            checkIn: checkInDate,
            checkOut: checkOutDate,
        },
    };
};

export const createBooking = async (req, res, next) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const { error, data } = validateBookingInput(req.body ?? {});
        if (error) {
            return res.status(400).json({ message: error });
        }

        const listingExists = await Listing.findById(data.listing);
        if (!listingExists) {
            return res.status(404).json({ message: 'Listing not found' });
        }

        if (!listingExists.availability) {
            return res.status(400).json({ message: 'Listing is currently unavailable' });
        }

        const overlappingBooking = await Booking.findOne({
            listing: data.listing,
            status: { $in: ['pending', 'confirmed'] },
            checkIn: { $lt: data.checkOut },
            checkOut: { $gt: data.checkIn },
        });
        if (overlappingBooking) {
            return res.status(409).json({ message: 'Listing is already booked for the selected dates' });
        }

        const nights = calculateBookingNights(data.checkIn, data.checkOut);
        const totalAmount = Number((nights * listingExists.pricePerNight).toFixed(2));

        const booking = await Booking.create({
            user: req.user.id,
            listing: data.listing,
            checkIn: data.checkIn,
            checkOut: data.checkOut,
            totalAmount,
        });

        return res.status(201).json(booking);
    } catch (error) {
        return next(error);
    }
};

export const getUserBookings = async (req, res, next) => {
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

        const bookings = await Booking.find({ user: req.user.id })
            .populate('listing')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);
        return res.json(bookings);
    } catch (error) {
        return next(error);
    }
};

export const cancelBooking = async (req, res, next) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid booking ID' });
        }

        const booking = await Booking.findById(req.params.id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        const isOwner = booking.user?.toString() === String(req.user.id);
        if (!isOwner && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Not authorized to cancel this booking' });
        }

        if (booking.status === 'cancelled') {
            return res.status(400).json({ message: 'Booking is already cancelled' });
        }

        booking.status = 'cancelled';
        const updated = await booking.save();
        return res.json({ message: 'Booking cancelled', booking: updated });
    } catch (error) {
        return next(error);
    }
};

export {
    createBooking as CreateBooking,
    getUserBookings as GetUserBookings,
    cancelBooking as CancelBooking,
};
