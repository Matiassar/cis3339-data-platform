// Centralized error-handling middleware

module.exports = function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || err.status || 500;

  if (
    err.name === 'ValidationError' ||
    err.name === 'CastError' ||
    err.type === 'entity.parse.failed'
  ) {
    statusCode = 400;
  }

  if (
    !Number.isInteger(statusCode) ||
    statusCode < 400 ||
    statusCode > 599
  ) {
    statusCode = 500;
  }

  const messages = {
    400: 'Invalid request or validation failed',
    401: 'Authentication required',
    403: 'Access denied',
    404: 'Resource not found',
    405: 'Method not allowed',
    406: 'Request cannot be accepted',
    409: 'Resource conflict',
    413: 'Request is too large',
    415: 'Unsupported media type',
    422: 'Unable to process request',
    429: 'Too many requests',
    500: 'Internal server error'
  };

  const message =
    statusCode >= 500
      ? 'Internal server error'
      : messages[statusCode] || 'Request failed';

  if (statusCode >= 500) {
    console.error('Unexpected server error:', err.name);
  }

  return res.status(statusCode).json({
    error: message
  });
};
