import mongoose from 'mongoose';
import Listing from '../models/Listing.js';

const UPDATABLE_FIELDS = ['title', 'description', 'pricePerNight', 'location', 'amenities', 'images', 'availability'];

/** Check whether the authenticated user owns the listing or holds admin privileges. */
export const canModifyListing = (listing, user) => {
    if (!listing || !user) return false;
    if (user.role === 'admin') return true;
    const requesterId = user.id ?? user._id;
    return Boolean(requesterId && listing.host?.toString() === String(requesterId));
};

const parsePositivePrice = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

// Create Listing
export const createListing = async (req, res) => {
    try {
        const { title, description, pricePerNight, location, amenities, images } = req.body ?? {};

        if (typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({ message: 'Title is required' });
        }
        if (typeof description !== 'string' || !description.trim()) {
            return res.status(400).json({ message: 'Description is required' });
        }
        if (typeof location !== 'string' || !location.trim()) {
            return res.status(400).json({ message: 'Location is required' });
        }

        const validPrice = parsePositivePrice(pricePerNight);
        if (validPrice === null) {
            return res.status(400).json({ message: 'pricePerNight must be a positive number' });
        }

        const listing = await Listing.create({
            title: title.trim(),
            description: description.trim(),
            pricePerNight: validPrice,
            location: location.trim(),
            amenities: Array.isArray(amenities) ? amenities : [],
            images: Array.isArray(images) ? images : [],
            host: req.user.id,
        });

        return res.status(201).json(listing);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Get All Listings
export const getListings = async (req, res) => {
    try {
        const listings = await Listing.find().populate('host', 'name email');
        return res.json(listings);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Get Single Listing
export const getListing = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid listing ID' });
        }

        const listing = await Listing.findById(req.params.id).populate('host', 'name email');
        if (!listing) {
            return res.status(404).json({ message: 'Listing not found' });
        }

        return res.json(listing);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Update Listing
export const updateListing = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid listing ID' });
        }

        const listing = await Listing.findById(req.params.id);
        if (!listing) {
            return res.status(404).json({ message: 'Listing not found' });
        }

        if (!canModifyListing(listing, req.user)) {
            return res.status(403).json({ message: 'Not authorized to update this listing' });
        }

        const payload = req.body ?? {};
        for (const field of UPDATABLE_FIELDS) {
            if (!(field in payload)) continue;

            if (field === 'pricePerNight') {
                const validPrice = parsePositivePrice(payload.pricePerNight);
                if (validPrice === null) {
                    return res.status(400).json({ message: 'pricePerNight must be a positive number' });
                }
                listing.pricePerNight = validPrice;
            } else {
                listing[field] = payload[field];
            }
        }

        const updated = await listing.save();
        return res.json(updated);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Delete Listing
export const deleteListing = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid listing ID' });
        }

        const listing = await Listing.findById(req.params.id);
        if (!listing) {
            return res.status(404).json({ message: 'Listing not found' });
        }

        if (!canModifyListing(listing, req.user)) {
            return res.status(403).json({ message: 'Not authorized to delete this listing' });
        }

        await listing.deleteOne();
        return res.json({ message: 'Listing deleted' });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export {
    createListing as CreateListing,
    getListings as GetListings,
    getListing as GetListingById,
    updateListing as UpdateListing,
    deleteListing as DeleteListing,
};
