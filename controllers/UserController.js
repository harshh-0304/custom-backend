import User from '../models/User.js';
import jwt from 'jsonwebtoken';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const sanitizeUser = (user) => {
    const raw = typeof user?.toObject === 'function' ? user.toObject() : { ...user };
    const { password: _password, __v: _v, ...safeUser } = raw;
    return safeUser;
};

const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const generateToken = (user) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('Server misconfigured: JWT_SECRET is not set');
    }
    return jwt.sign({ id: user._id }, secret, { algorithm: 'HS256', expiresIn: '30d' });
};

export const registerUser = async (req, res, next) => {
    try {
        const { name, email, password } = req.body ?? {};
        const normalizedEmail = normalizeEmail(email);

        if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
            return res.status(400).json({ message: 'Valid name (1-120 characters) is required' });
        }
        if (!normalizedEmail || normalizedEmail.length > 254 || !EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Valid email is required' });
        }
        if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
            return res.status(400).json({ message: 'Password must be 8 to 72 characters' });
        }

        const userExists = await User.findOne({ email: normalizedEmail });
        if (userExists) {
            return res.status(409).json({ message: 'User already exists' });
        }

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
        return next(error);
    }
};

export const loginUser = async (req, res, next) => {
    try {
        const { email, password } = req.body ?? {};
        const normalizedEmail = normalizeEmail(email);

        if (!normalizedEmail || typeof password !== 'string' || !password || password.length > 72) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const user = await User.findOne({ email: normalizedEmail }).select('+password');
        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        return res.json({
            token: generateToken(user),
            user: sanitizeUser(user),
        });
    } catch (error) {
        return next(error);
    }
};

export const getUserProfile = async (req, res) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Not authorized' });
    }
    return res.json(sanitizeUser(req.user));
};

export { registerUser as register, loginUser as login };
