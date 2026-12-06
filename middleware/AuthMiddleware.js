import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { AppError } from "./ErrorMiddleware.js";

export const extractToken = (req) => {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  if (req.cookies?.token) {
    return req.cookies.token;
  }

  const rawCookie = req.headers?.cookie;
  if (typeof rawCookie === "string") {
    const match = rawCookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("token="));
    if (match) {
      const token = decodeURIComponent(match.slice(6).trim());
      if (token) return token;
    }
  }

  return null;
};

export const protect = async (req, res, next) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ message: "Authentication required. Missing token." });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return next(new AppError("JWT_SECRET is not configured on the server.", 500));
    }

    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(401).json({ message: "Authenticated user no longer exists." });
    }

    req.user = user;
    return next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired authentication token." });
  }
};

export const isAuthenticatedUser = protect;

export const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Role (${req.user?.role || "anonymous"}) is not authorized to access this resource.`,
      });
    }
    return next();
  };
};

export default protect;
