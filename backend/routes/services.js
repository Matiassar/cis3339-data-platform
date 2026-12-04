// This file contains API endpoints for interacting with the "services" collection of the MongoDB database
const express = require('express');
const router = express.Router();

// CHANGES (S1 security) in this file:
//   REMOVED: const authMiddleWare = require('../auth/authMiddleWare')  (old alias, auth only)
//   REMOVED: const org = process.env.ORG_ID  (one hard-coded org for every user)
//   ADDED:   requireAuth, requireRole, withOrg, plus mongoose (for id checks)
//   ADDED:   isValidId and serviceFields helpers below
//
// Security (S1):
//   requireAuth  - every route: 401 without a valid JWT
//   requireRole  - create / update / delete only: 403 unless the user is an editor
//   withOrg      - every query: scoped to req.user.orgId (from the JWT, never the body or URL).
//                  Services keep their org in the `org` field (the withOrg default).
// A service in another org simply doesn't match the filter, so it comes back as 404.
const requireAuth = require('../auth/requireAuth');
const requireRole = require('../auth/requireRole');
const withOrg = require('../auth/withOrg');

// import services schema
const mongoose = require('mongoose');
const { services, events } = require('../models/models');

// Malformed ids can never match a service, so treat them as "not found" instead of a 500 CastError.
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// Only these fields can be set from the request body. Anything else (org, _id) is ignored,
// so a client can never move a service into another org or overwrite its id.
const serviceFields = (body = {}) => {
  const fields = {};
  for (const key of ['name', 'description', 'status']) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  return fields;
};

// API endpoint to all services for org
// REMOVED: authMiddleWare and the `org: org` (env var) filter
// ADDED:   requireAuth + org-scoped filter
router.get('/', requireAuth, async (req, res, next) => {
  try {
    res.json(await services.find(withOrg({}, req)).sort({ updatedAt: -1 }));
  } catch (error) {
    next(error);
  }
});

// API endpoint to GET single service by ID
// REMOVED: authMiddleWare and the `org: org` (env var) filter
// ADDED:   requireAuth, withOrg, 404 (was 400) when not found / other org / bad id
router.get('/id/:id', requireAuth, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Service not found');
    const data = await services.findOne(withOrg({ _id: req.params.id }, req));
    if (!data) return res.status(404).send('Service not found');
    res.json(data);
  } catch (error) {
    next(error);
  }
});

// API endpoint to GET entries based on search query
// REMOVED: authMiddleWare and `const dbQuery = { org: org }` (env var org)
// ADDED:   requireAuth and org applied through withOrg after the search fields are set
router.get('/search', requireAuth, async (req, res, next) => {
  const filter = {};
  switch (req.query.searchBy) {
    case 'name':
      filter.name = { $regex: `${req.query.name}`, $options: 'i' };
      break;
    case 'description':
      filter.description = { $regex: `${req.query.description}`, $options: 'i' };
      break;
    default:
      return res.status(400).send('invalid searchBy');
  }
  try {
    // Org is merged in last by withOrg, so nothing in the query string can override it.
    res.json(await services.find(withOrg(filter, req)));
  } catch (error) {
    next(error);
  }
});

// API endpoint to POST new service
// REMOVED: authMiddleWare and `newService.org = [org]` (env var org, wrapped in an array)
// ADDED:   requireAuth + requireRole('editor'); org comes from the JWT; only known fields are saved
router.post('/', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    await services.create(withOrg(serviceFields(req.body), req));
    res.status(200).send('New service created successfully');
  } catch (error) {
    next(error);
  }
});

// API endpoint to PUT -> update service
// REMOVED: authMiddleWare and findByIdAndUpdate(id, req.body), which could edit ANY org's
//          service and let the body change its org
// ADDED:   requireAuth + requireRole('editor'), org-scoped findOneAndUpdate, only known fields
router.put('/update/:id', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Service not found.');
    const data = await services.findOneAndUpdate(
      withOrg({ _id: req.params.id }, req),
      serviceFields(req.body),
      { runValidators: true }
    );
    if (!data) return res.status(404).send('Service not found.');
    res.status(201).send('Service updated successfully');
  } catch (error) {
    next(error);
  }
});

// API endpoint to hard DELETE service by ID
// REMOVED: authMiddleWare and the `org: org` (env var) filters
// ADDED:   requireAuth + requireRole('editor'); both the "in use" check and the delete are org-scoped
router.delete('/:id', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Service not found');

    // only delete service if no events are using that service
    const serviceEvents = await events.find(withOrg({ services: req.params.id }, req));
    if (serviceEvents.length !== 0) {
      return res
        .status(400)
        .send('Service can not be deleted since it is being used by events.');
    }

    const data = await services.findOneAndDelete(withOrg({ _id: req.params.id }, req));
    if (!data) return res.status(404).send('Service not found');
    res.status(200).send('Service deleted successfully');
  } catch (error) {
    next(error);
  }
});

module.exports = router;
