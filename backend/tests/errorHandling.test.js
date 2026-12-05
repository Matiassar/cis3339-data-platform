const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const errorHandler = require('../middleware/errorHandler');

// Simulate an Express response
function runErrorHandler(error) {
  const response = {
    headersSent: false,
    statusCode: null,
    body: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(body) {
      this.body = body;
      return this;
    }
  };

  errorHandler(error, {}, response, () => {
    assert.fail('Error should have been handled');
  });

  return response;
}

// Test Mongoose validation errors
test('Validation errors return 400 JSON', () => {
  const error = new mongoose.Error.ValidationError();

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Invalid request or validation failed'
  });
});

// Test malformed database identifiers
test('Cast errors return 400 JSON', () => {
  const error = new mongoose.Error.CastError(
    'ObjectId',
    'invalid-id',
    '_id'
  );

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Invalid request or validation failed'
  });
});

// Test malformed JSON requests
test('Malformed JSON returns 400 JSON', () => {
  const error = new SyntaxError('Unexpected token');
  error.type = 'entity.parse.failed';

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Invalid request or validation failed'
  });
});

// Test nonexistent resources
test('Not found errors return 404 JSON', () => {
  const error = new Error('Route not found');
  error.statusCode = 404;

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, {
    error: 'Resource not found'
  });
});

// Test unexpected server errors
test('Unexpected errors return 500 JSON', () => {
  const error = new Error('Unexpected database failure');

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: 'Internal server error'
  });
});

// Test sensitive information protection
test('Server errors do not expose sensitive information', () => {
  const error = new Error('Database password: test-secret');
  error.stack = 'Sensitive internal stack trace';
  error.databaseDetails = {
    password: 'test-secret'
  };

  const response = runErrorHandler(error);
  const body = JSON.stringify(response.body);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: 'Internal server error'
  });

  assert.equal(body.includes('test-secret'), false);
  assert.equal(body.includes('stack trace'), false);
  assert.equal(body.includes('databaseDetails'), false);
});

// Test invalid HTTP status codes
test('Invalid error status codes default to 500', () => {
  const error = new Error('Invalid status');
  error.statusCode = 999;

  const response = runErrorHandler(error);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    error: 'Internal server error'
  });
});

// Test errors after response headers have been sent
test('Errors are forwarded when headers are already sent', () => {
  const error = new Error('Response already started');
  const response = {
    headersSent: true
  };

  let forwardedError;

  errorHandler(error, {}, response, (err) => {
    forwardedError = err;
  });

  assert.equal(forwardedError, error);
});
