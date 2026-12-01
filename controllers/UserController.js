import User from '../models/User.js';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

dotenv.config();

/** Strip sensitive fields such as password hash before returning a user object. */
export const sanitizeUser = (user) => {
    const raw = typeof user?.toObject === 'function' ? user.toObject() : { ...user };
    const { password: _password, __v: _v, ...safeUser } = raw;
    return safeUser;
};

const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

// Generate JWT Token
const generateToken = (user) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('Server misconfigured: JWT_SECRET is not set');
    }
    return jwt.sign({ id: user._id }, secret, { expiresIn: '30d' });
};

// User Registration
export const registerUser = async (req, res) => {
    try {
        const { name, email, password } = req.body ?? {};
        const normalizedEmail = normalizeEmail(email);

        if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: 'Name is required' });
        }
        if (!normalizedEmail || !normalizedEmail.includes('@')) {
            return res.status(400).json({ message: 'Valid email is required' });
        }
        if (typeof password !== 'string' || password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters' });
        }

        const userExists = await User.findOne({ email: normalizedEmail });
        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        // Ignore client-supplied roles to prevent privilege escalation on signup
        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            password,
        });

        return res.status(201).json({
            token: generateToken(user),
            user: sanitizeUser(user),
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// User Login
export const loginUser = async (req, res) => {
    try {
        const { email, password } = req.body ?? {};
        const normalizedEmail = normalizeEmail(email);

        if (!normalizedEmail || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const user = await User.findOne({ email: normalizedEmail });
        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        return res.json({
            token: generateToken(user),
            user: sanitizeUser(user),
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// Get Profile
export const getUserProfile = async (req, res) => {
    try {
        if (!req.user?.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const user = await User.findById(req.user.id).select('-password');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        return res.json(user);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export { registerUser as register, loginUser as login };
