import mongoose from 'mongoose';

const ListingSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    pricePerNight: { type: Number, required: true, min: 0.01 },
    location: { type: String, required: true, trim: true },
    images: [{ type: String, required: true }],
    host: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amenities: [{ type: String, trim: true }],
    availability: { type: Boolean, default: true },
}, { timestamps: true });

ListingSchema.index({ host: 1, availability: 1 });

export default mongoose.model('Listing', ListingSchema);
