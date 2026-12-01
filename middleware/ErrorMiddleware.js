/**
 * Operational application error with an explicit HTTP status code.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Global Express error handling middleware.
 */
const errorHandler = (err, req, res, _next) => {
  let statusCode = err?.statusCode || 500;
  let message = err?.message || "Internal server error";

  if (err?.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${err.path || "resource"} identifier`;
  } else if (err?.code === 11000) {
    statusCode = 409;
    const dupField = Object.keys(err.keyValue || {})[0] || "field";
    message = `Duplicate value for ${dupField}`;
  } else if (err?.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors || {})
      .map((item) => item.message)
      .join(", ");
  }

  const status = `${statusCode}`.startsWith("4") ? "fail" : "error";
  return res.status(statusCode).json({
    status,
    message,
    ...(process.env.NODE_ENV === "development" && err?.stack ? { stack: err.stack } : {}),
  });
};

export default errorHandler;
