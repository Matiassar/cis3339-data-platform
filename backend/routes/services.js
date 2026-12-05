// This file contains API endpoints for interacting with the "services" collection of the MongoDB database

const express = require('express');
const router = express.Router();

// Security (S1):
// requireAuth - every route requires a valid JWT.
// requireRole - create, update and delete require editor access.
// withOrg - every query is scoped to req.user.orgId.
// Services belonging to another organization return 404.

const requireAuth = require('../auth/requireAuth');
const requireRole = require('../auth/requireRole');
const withOrg = require('../auth/withOrg');

// Import services schema
const mongoose = require('mongoose');
const { services, events } = require('../models/models');

// Malformed IDs are treated as not found.
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// Only approved fields can be set from the request body.
// Organization and ID fields cannot be overwritten.
const serviceFields = (body = {}) => {
  const fields = {};

  for (const key of ['name', 'description', 'status']) {
    if (body[key] !== undefined) {
      fields[key] = body[key];
    }
  }

  return fields;
};

// GET all services for the organization
router.get('/', requireAuth, async (req, res, next) => {
  try {
    res.json(
      await services.find(withOrg({}, req)).sort({ updatedAt: -1 })
    );
  } catch (error) {
    next(error);
  }
});

// GET single service by ID
router.get('/id/:id', requireAuth, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(404).json({
        error: 'Service not found'
      });
    }

    const data = await services.findOne(
      withOrg({ _id: req.params.id }, req)
    );

    if (!data) {
      return res.status(404).json({
        error: 'Service not found'
      });
    }

    res.json(data);
  } catch (error) {
    next(error);
  }
});

// GET services based on search query
router.get('/search', requireAuth, async (req, res, next) => {
  try {
    const filter = {};

    switch (req.query.searchBy) {
      case 'name':
        filter.name = {
          $regex: `${req.query.name}`,
          $options: 'i'
        };
        break;

      case 'description':
        filter.description = {
          $regex: `${req.query.description}`,
          $options: 'i'
        };
        break;

      default:
        return res.status(400).json({
          error: 'Invalid searchBy parameter'
        });
    }

    // Organization scope cannot be overridden by the query.
    res.json(await services.find(withOrg(filter, req)));
  } catch (error) {
    next(error);
  }
});

// POST new service (editor only)
router.post(
  '/',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      await services.create(
        withOrg(serviceFields(req.body), req)
      );

      res.status(200).send('New service created successfully');
    } catch (error) {
      next(error);
    }
  }
);

// PUT update service (editor only)
router.put(
  '/update/:id',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      if (!isValidId(req.params.id)) {
        return res.status(404).json({
          error: 'Service not found'
        });
      }

      const data = await services.findOneAndUpdate(
        withOrg({ _id: req.params.id }, req),
        serviceFields(req.body),
        { runValidators: true }
      );

      if (!data) {
        return res.status(404).json({
          error: 'Service not found'
        });
      }

      res.status(201).send('Service updated successfully');
    } catch (error) {
      next(error);
    }
  }
);

// DELETE service by ID (editor only)
router.delete(
  '/:id',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      if (!isValidId(req.params.id)) {
        return res.status(404).json({
          error: 'Service not found'
        });
      }

      // Only delete a service if no events are using it.
      const serviceEvents = await events.find(
        withOrg({ services: req.params.id }, req)
      );

      if (serviceEvents.length !== 0) {
        return res.status(400).json({
          error: 'Service can not be deleted since it is being used by events.'
        });
      }

      const data = await services.findOneAndDelete(
        withOrg({ _id: req.params.id }, req)
      );

      if (!data) {
        return res.status(404).json({
          error: 'Service not found'
        });
      }

      res.status(200).send('Service deleted successfully');
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
