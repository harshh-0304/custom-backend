import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Listing from '../models/Listing.js';

/** Validate booking input payload and return normalized values or an error message. */
export const validateBookingInput = ({ listing, checkIn, checkOut, totalAmount }) => {
    if (!mongoose.Types.ObjectId.isValid(listing)) {
        return { error: 'Invalid listing ID' };
    }

    const checkInDate = new Date(checkIn);
    const checkOutDate = new Date(checkOut);
    if (Number.isNaN(checkInDate.getTime()) || Number.isNaN(checkOutDate.getTime())) {
        return { error: 'Valid checkIn and checkOut dates are required' };
    }
    if (checkOutDate <= checkInDate) {
        return { error: 'checkOut date must be after checkIn date' };
    }

    const amount = Number(totalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
        return { error: 'totalAmount must be a positive number' };
    }

    return {
        data: {
            listing,
            checkIn: checkInDate,
            checkOut: checkOutDate,
            totalAmount: amount,
        },
    };
};

// Create Booking
export const createBooking = async (req, res) => {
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

        const booking = await Booking.create({
            user: req.user.id,
            ...data,
        });

        return res.status(201).json(booking);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Get User Bookings
export const getUserBookings = async (req, res) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const bookings = await Booking.find({ user: req.user.id })
            .populate('listing')
            .sort({ createdAt: -1 });
        return res.json(bookings);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Cancel Booking
export const cancelBooking = async (req, res) => {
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
        return res.status(500).json({ message: error.message });
    }
};

export {
    createBooking as CreateBooking,
    getUserBookings as GetUserBookings,
    cancelBooking as CancelBooking,
};
