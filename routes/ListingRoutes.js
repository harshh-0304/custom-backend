import express from 'express';
import {
    CreateListing,
    GetListings,
    GetListingById,
    UpdateListing,
    DeleteListing
} from '../controllers/ListingController.js';
import { protect, authorizeRoles } from '../middleware/AuthMiddleware.js';

const Router = express.Router();

Router.post('/', protect, authorizeRoles('host', 'admin'), CreateListing);
Router.get('/', GetListings);
Router.get('/:id', GetListingById);
Router.put('/:id', protect, authorizeRoles('host', 'admin'), UpdateListing);
Router.delete('/:id', protect, authorizeRoles('host', 'admin'), DeleteListing);

export default Router;
