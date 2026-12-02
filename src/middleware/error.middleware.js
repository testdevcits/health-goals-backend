const { errorResponse } = require('../utils/response');

class AppError extends Error {
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
  }
}

const notFoundHandler = (req, res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
};

const errorHandler = (err, req, res, next) => {
  const feedRequest = /^\/api\/v1\/community\/(?:feed(?:[/?]|$)|groups\/[^/?]+\/(?:feed|posts)(?:[/?]|$))/.test(req.originalUrl || '');
  if (feedRequest && ['entity.too.large', 'entity.parse.failed'].includes(err.type)) {
    return errorResponse(res, 400, err.type === 'entity.too.large' ? 'Feed payload exceeds the 7 MiB JSON limit' : 'Invalid JSON payload', { code: 'VALIDATION_ERROR' });
  }
  const statusCode = err.statusCode || 500;
  const message = err.isOperational ? err.message : 'Internal server error';
  const details = err.details || null;

  if (!err.isOperational) {
    console.error('Request failed', { name: err.name, code: err.code, requestId: req.requestId });
  }

  return errorResponse(res, statusCode, message, details);
};

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler
};
