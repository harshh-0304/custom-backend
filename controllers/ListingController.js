import mongoose from 'mongoose';
import Listing from '../models/Listing.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_IMAGES = 20;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

const isValidHttpUrl = (value) => {
    if (typeof value !== 'string') return false;
    try {
        const url = new URL(value.trim());
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
};

export const validateListingPayload = (payload = {}, { partial = false } = {}) => {
    const cleaned = {};
    const body = payload && typeof payload === 'object' ? payload : {};

    for (const field of ['title', 'description', 'location']) {
        if (field in body) {
            if (typeof body[field] !== 'string' || !body[field].trim()) {
                return { error: `${field} must be a non-empty string` };
            }
            cleaned[field] = body[field].trim();
        } else if (!partial) {
            return { error: `${field} is required` };
        }
    }

    if ('pricePerNight' in body || !partial) {
        const validPrice = parsePositivePrice(body.pricePerNight);
        if (validPrice === null) {
            return { error: 'pricePerNight must be a positive number' };
        }
        cleaned.pricePerNight = validPrice;
    }

    if ('amenities' in body) {
        if (!Array.isArray(body.amenities) || body.amenities.some((item) => typeof item !== 'string')) {
            return { error: 'amenities must be an array of strings' };
        }
        cleaned.amenities = body.amenities.map((item) => item.trim()).filter(Boolean);
    } else if (!partial) {
        cleaned.amenities = [];
    }

    if ('images' in body) {
        if (
            !Array.isArray(body.images) ||
            body.images.length > MAX_IMAGES ||
            body.images.some((url) => !isValidHttpUrl(url))
        ) {
            return { error: 'images must be an array of valid http/https URLs' };
        }
        cleaned.images = body.images.map((url) => url.trim());
    } else if (!partial) {
        cleaned.images = [];
    }

    if ('availability' in body) {
        if (typeof body.availability !== 'boolean') {
            return { error: 'availability must be a boolean' };
        }
        cleaned.availability = body.availability;
    }

    return { data: cleaned };
};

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

export const createListing = async (req, res, next) => {
    try {
        const { error, data } = validateListingPayload(req.body ?? {}, { partial: false });
        if (error) {
            return res.status(400).json({ message: error });
        }

        const listing = await Listing.create({
            ...data,
            host: req.user.id,
        });

        return res.status(201).json(listing);
    } catch (error) {
        return next(error);
    }
};

export const getListings = async (req, res, next) => {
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
            .populate('host', 'name')
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit);
        return res.json(listings);
    } catch (error) {
        return next(error);
    }
};

export const getListing = async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid listing ID' });
        }

        const listing = await Listing.findById(req.params.id).populate('host', 'name');
        if (!listing) {
            return res.status(404).json({ message: 'Listing not found' });
        }

        return res.json(listing);
    } catch (error) {
        return next(error);
    }
};

export const updateListing = async (req, res, next) => {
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

        const { error, data } = validateListingPayload(req.body ?? {}, { partial: true });
        if (error) {
            return res.status(400).json({ message: error });
        }

        Object.assign(listing, data);
        const updated = await listing.save();
        return res.json(updated);
    } catch (error) {
        return next(error);
    }
};

export const deleteListing = async (req, res, next) => {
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
        return next(error);
    }
};

export {
    createListing as CreateListing,
    getListings as GetListings,
    getListing as GetListingById,
    updateListing as UpdateListing,
    deleteListing as DeleteListing,
};
