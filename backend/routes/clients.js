// This file stores all the API endpoints for making calls to the "clients" collection in the MongoDB database

// Import functionalities
const express = require('express');
const router = express.Router();

// CHANGES (S1 security) in this file:
//   REMOVED: const authMiddleWare = require('../auth/authMiddleWare')
//   REMOVED: const org = process.env.ORG_ID
//   REMOVED: the ObjectId import from mongodb
//   ADDED: requireAuth, requireRole, withOrg, plus mongoose
//   ADDED: isValidId and clientScope helpers below
//
// Security (S1):
//   requireAuth - every route requires a valid JWT
//   requireRole - create / update / delete require editor access
//   withOrg - every query is scoped to req.user.orgId
// A client in another org comes back as 404.

const requireAuth = require('../auth/requireAuth');
const requireRole = require('../auth/requireRole');
const withOrg = require('../auth/withOrg');

// importing data model schemas
const mongoose = require('mongoose');
const { clients, events } = require('../models/models');

// Malformed IDs are treated as not found.
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);
const clientScope = (filter, req) => withOrg(filter, req, 'orgs');

// API Endpoint to Get all clients (this org only)
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const cli = await clients.find(clientScope({}, req));
    res.json(cli);
  } catch (error) {
    next(error);
  }
});

// API endpoint to GET single client by ID
router.get('/id/:id', requireAuth, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(404).json({
        error: 'Client not found'
      });
    }

    const data = await clients.findOne(
      clientScope({ _id: req.params.id }, req)
    );

    if (!data) {
      return res.status(404).json({
        error: 'Client not found'
      });
    }

    res.json(data);
  } catch (error) {
    next(error);
  }
});

// API endpoint to GET entries based on search query
// Ex: '...?firstName=Bob&lastName=&searchBy=name'
router.get('/search', requireAuth, async (req, res, next) => {
  try {
    let queryArray = [];
    let regexOptions = 'i';

    switch (req.query.searchBy) {
      case 'name':
        if (req.query.firstName) {
          const firstNameRegex = new RegExp(
            `.*${req.query.firstName}.*`,
            regexOptions
          );

          queryArray.push({
            firstName: { $regex: firstNameRegex }
          });
        }

        if (req.query.lastName) {
          const lastNameRegex = new RegExp(
            `.*${req.query.lastName}.*`,
            regexOptions
          );

          queryArray.push({
            lastName: { $regex: lastNameRegex }
          });
        }
        break;

      case 'number':
        if (req.query.phoneNumber) {
          const phoneNumberRegex = new RegExp(
            `.*${req.query.phoneNumber}.*`,
            regexOptions
          );

          queryArray.push({
            'phoneNumber.primary': {
              $regex: phoneNumberRegex
            }
          });
        }
        break;

      default:
        return res.status(400).json({
          error: 'Invalid searchBy parameter'
        });
    }

    // Org is merged in last by withOrg.
    const dbQuery = clientScope(
      queryArray.length ? { $and: queryArray } : {},
      req
    );

    res.json(await clients.find(dbQuery));
  } catch (error) {
    if (error instanceof SyntaxError) {
      return res.status(400).json({
        error: 'Invalid search expression'
      });
    }

    next(error);
  }
});

// POST create new client (editor only)
router.post(
  '/',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      // The org always comes from the token.
      const newClient = {
        ...req.body,
        orgs: [req.user.orgId]
      };

      await clients.create(newClient);

      res.status(200).send('New client created successfully');
    } catch (error) {
      next(error);
    }
  }
);

// API endpoint to PUT update client (editor only)
router.put(
  '/update/:id',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      if (!isValidId(req.params.id)) {
        return res.status(404).json({
          error: 'Client not found'
        });
      }

      // A client cannot be moved to another org or re-keyed.
      const { _id, orgs, ...updates } = req.body;

      const data = await clients.findOneAndUpdate(
        clientScope({ _id: req.params.id }, req),
        updates
      );

      if (!data) {
        return res.status(404).json({
          error: 'Client not found'
        });
      }

      res.status(201).send('Client updated successfully');
    } catch (error) {
      next(error);
    }
  }
);

// API endpoint to hard delete client by ID (editor only)
// Only allowed if the client is not signed up for events.
router.delete(
  '/:id',
  requireAuth,
  requireRole('editor'),
  async (req, res, next) => {
    try {
      if (!isValidId(req.params.id)) {
        return res.status(404).json({
          error: 'Client not found'
        });
      }

      const client = await clients.findOne(
        clientScope({ _id: req.params.id }, req)
      );

      if (!client) {
        return res.status(404).json({
          error: 'Client not found'
        });
      }

      // Events keep their org in the org field.
      const signedUp = await events.find(
        withOrg({ attendees: req.params.id }, req)
      );

      if (signedUp.length > 0) {
        return res.status(406).json({
          error: "Client is signed up for events and can't be deleted."
        });
      }

      const deleted = await clients.findOneAndDelete(
        clientScope({ _id: req.params.id }, req)
      );

      if (!deleted) {
        return res.status(404).json({
          error: 'Client not found'
        });
      }

      res.status(200).send('Client deleted successfully');
    } catch (error) {
      next(error);
    }
  }
);

// GET clients by zip code for dashboard (this org only)
router.get('/byzip', requireAuth, async (req, res, next) => {
  try {
    // Aggregate does not auto-cast organization IDs.
    const match = clientScope(
      { 'address.zip': { $exists: true, $ne: '' } },
      req
    );

    match.orgs = new mongoose.Types.ObjectId(match.orgs);

    const data = await clients.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$address.zip',
          count: { $sum: 1 }
        }
      }
    ]);

    res.json(data);
  } catch (error) {
    next(error);
  }
});

module.exports = router;