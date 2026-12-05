// This is the main file for the backend

// import functionalities
const express = require('express');
const mongoose = require('mongoose');
const morgan = require('morgan');
const cors = require('cors');

// allow using a .env file
require('dotenv').config();

// creates a new instance of express application
const app = express();

// add cors header to the server
app.use(
  cors({
    origin: process.env.CORS_ORIGIN
  })
);

// suppress mongoose warning to prepare for new version
mongoose.set('strictQuery', false);

// sets up mongoose for the mongoDB connection
mongoose
  .connect(process.env.MONGO_URL)
  .then(() => {
    console.log('Database connection Success!');
  })
  .catch(() => {
    console.error('Mongo Connection Error');
  });

// declare port number for the api
const PORT = process.env.PORT || 3000;

// setup and access request body
app.use(express.json());
app.use(morgan('dev'));

// public health check endpoint
app.get('/health', (req, res) => {
  const dbStatus =
    mongoose.connection.readyState === 1
      ? 'connected'
      : 'disconnected';

  res.status(200).json({
    status: 'ok',
    db: dbStatus
  });
});

// setup middleware for routes
app.use('/clients', require('./routes/clients'));
app.use('/events', require('./routes/events'));
app.use('/org', require('./routes/org'));
app.use('/services', require('./routes/services'));
app.use('/users', require('./routes/users'));

// handle requests to nonexistent routes
app.use((req, res, next) => {
  const error = new Error('Route not found');
  error.statusCode = 404;
  next(error);
});

// centralized error-handling middleware
app.use((err, req, res, next) => {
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
});

// start the server
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
