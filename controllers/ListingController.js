import mongoose from 'mongoose';
import Listing from '../models/Listing.js';

const UPDATABLE_FIELDS = ['title', 'description', 'pricePerNight', 'location', 'amenities', 'images', 'availability'];
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const buildListingFilter = (query = {}) => {
    const filter = {};
    if (typeof query.location === 'string' && query.location.trim()) {
        filter.location = { $regex: escapeRegex(query.location.trim()), $options: 'i' };
    }

    const priceRange = {};
    if (query.minPrice !== undefined && query.minPrice !== '') {
        const min = Number(query.minPrice);
        if (Number.isFinite(min) && min >= 0) priceRange.$gte = min;
    }
    if (query.maxPrice !== undefined && query.maxPrice !== '') {
        const max = Number(query.maxPrice);
        if (Number.isFinite(max) && max >= 0) priceRange.$lte = max;
    }
    if (Object.keys(priceRange).length > 0) {
        filter.pricePerNight = priceRange;
    }

    if (query.available === 'true') filter.availability = true;
    else if (query.available === 'false') filter.availability = false;

    return filter;
};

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

export const getListings = async (req, res) => {
    try {
        const filter = buildListingFilter(req.query);
        const rawPage = Number.parseInt(String(req.query?.page ?? '1'), 10);
        const rawLimit = Number.parseInt(String(req.query?.limit ?? DEFAULT_LIMIT), 10);
        const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
        const limit =
            Number.isFinite(rawLimit) && rawLimit > 0
                ? Math.min(rawLimit, MAX_LIMIT)
                : DEFAULT_LIMIT;

        const listings = await Listing.find(filter)
            .populate('host', 'name email')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);
        return res.json(listings);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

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
