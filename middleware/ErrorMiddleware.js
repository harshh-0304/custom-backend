export class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith("4") ? "fail" : "error";
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

const errorHandler = (err, _req, res, _next) => {
  let statusCode = err?.statusCode || 500;
  let message = err?.message || "Internal server error";
  let isOperational = Boolean(err?.isOperational);

  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && statusCode === 400)) {
    statusCode = 400;
    message = "Malformed JSON request body";
    isOperational = true;
  } else if (err?.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${err.path || "resource"} identifier`;
    isOperational = true;
  } else if (err?.code === 11000) {
    statusCode = 409;
    const dupField = Object.keys(err.keyValue || {})[0] || "field";
    message = `Duplicate value for ${dupField}`;
    isOperational = true;
  } else if (err?.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors || {})
      .map((item) => item.message)
      .join(", ");
    isOperational = true;
  } else if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Invalid or expired authentication token";
    isOperational = true;
  }

  if (statusCode >= 500 && !isOperational && process.env.NODE_ENV !== "development") {
    message = "Internal server error";
  }

  const status = `${statusCode}`.startsWith("4") ? "fail" : "error";
  return res.status(statusCode).json({
    status,
    message,
    ...(process.env.NODE_ENV === "development" && err?.stack ? { stack: err.stack } : {}),
  });
};

export default errorHandler;
