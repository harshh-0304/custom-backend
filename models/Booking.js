import mongoose from 'mongoose';

const BookingSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'Listing', required: true },
    checkIn: { type: Date, required: true },
    checkOut: { type: Date, required: true },
    totalAmount: { type: Number, required: true, min: 0.01 },
    status: { type: String, enum: ['pending', 'confirmed', 'cancelled'], default: 'pending' },
}, { timestamps: true });

BookingSchema.index({ listing: 1, status: 1, checkIn: 1, checkOut: 1 });
BookingSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('Booking', BookingSchema);
