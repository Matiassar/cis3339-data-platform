// This file stores all the API endpoints for making calls to the "clients" collection in the MongoDB database

// Import functionalities
const express = require('express');
const router = express.Router();

// CHANGES (S1 security) in this file:
//   REMOVED: const authMiddleWare = require('../auth/authMiddleWare')  (old alias, auth only)
//   REMOVED: const org = process.env.ORG_ID  (one hard-coded org for every user)
//   REMOVED: the `{ ObjectId }` import from 'mongodb' (no longer used)
//   ADDED:   requireAuth, requireRole, withOrg, plus mongoose (for id checks / aggregate cast)
//   ADDED:   isValidId and clientScope helpers below
//
// Security (S1):
//   requireAuth  - every route: 401 without a valid JWT
//   requireRole  - create / update / delete only: 403 unless the user is an editor
//   withOrg      - every query: scoped to req.user.orgId (from the JWT, never the body or URL).
//                  Clients keep their orgs in the `orgs` array, so we pass 'orgs'.
// A client in another org simply doesn't match the filter, so it comes back as 404.
const requireAuth = require('../auth/requireAuth');
const requireRole = require('../auth/requireRole');
const withOrg = require('../auth/withOrg');

// importing data model schemas
const mongoose = require('mongoose');
const { clients, events } = require('../models/models');

// Malformed ids can never match a client, so treat them as "not found" instead of a 500 CastError.
const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);
const clientScope = (filter, req) => withOrg(filter, req, 'orgs');

// API Endpoint to Get all clients (this org only)
// REMOVED: authMiddleWare and clients.find({}) which returned EVERY org's clients
// ADDED:   requireAuth + org-scoped filter
router.get('/', requireAuth, async (req, res) => {
  try {
    const cli = await clients.find(clientScope({}, req));
    res.json(cli);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// API endpoint to GET single client by ID  <-- reference pattern: auth + org scope
// REMOVED: authMiddleWare and the `orgs: org` (env var) filter
// ADDED:   requireAuth, withOrg via clientScope, 404 (was 400) when not found / other org / bad id
router.get('/id/:id', requireAuth, async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Client not found');
    const data = await clients.findOne(clientScope({ _id: req.params.id }, req));
    if (!data) return res.status(404).send('Client not found');
    res.json(data);
  } catch (error) {
    next(error);
  }
});

// API endpoint to GET entries based on search query
// Ex: '...?firstName=Bob&lastName=&searchBy=name'
// REMOVED: authMiddleWare and `const dbQuery = { orgs: org }` (env var org)
// ADDED:   requireAuth and org applied through withOrg after the $and is built
router.get('/search', requireAuth, async (req, res, next) => {
  let queryArray = [];
  let regexOptions = 'i';

  switch (req.query.searchBy) {
    case 'name':
      if (req.query.firstName) {
        const firstNameRegex = new RegExp(`.*${req.query.firstName}.*`, regexOptions);
        queryArray.push({ firstName: { $regex: firstNameRegex } });
      }
      if (req.query.lastName) {
        const lastNameRegex = new RegExp(`.*${req.query.lastName}.*`, regexOptions);
        queryArray.push({ lastName: { $regex: lastNameRegex } });
      }
      break;
    case 'number':
      if (req.query.phoneNumber) {
        const phoneNumberRegex = new RegExp(`.*${req.query.phoneNumber}.*`, regexOptions);
        queryArray.push({ 'phoneNumber.primary': { $regex: phoneNumberRegex } });
      }
      break;
    default:
      return res.status(400).send('invalid searchBy');
  }

  // Org is merged in last by withOrg, so nothing in the query string can override it.
  const dbQuery = clientScope(queryArray.length ? { $and: queryArray } : {}, req);
  try {
    res.json(await clients.find(dbQuery));
  } catch (error) {
    next(error);
  }
});

// POST create new client (editor only)
// REMOVED: authMiddleWare, `newClient.orgs = [org]` (env var org) and mutating req.body directly
// ADDED:   requireAuth + requireRole('editor'); orgs set from the JWT
router.post('/', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    // The org always comes from the token; any `orgs` sent in the body is discarded.
    const newClient = { ...req.body, orgs: [req.user.orgId] };
    await clients.create(newClient);
    res.status(200).send('New client created successfully');
  } catch (error) {
    next(error);
  }
});

// API endpoint to PUT update client (editor only)
// REMOVED: authMiddleWare and findByIdAndUpdate(id, req.body), which had NO org check
//          and let the body overwrite `orgs`
// ADDED:   requireAuth + requireRole('editor'), org-scoped findOneAndUpdate, orgs/_id stripped
//          from the body, 404 (was 400) when not found
router.put('/update/:id', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Client not found');
    // A client can't be moved to another org or re-keyed through an update.
    const { _id, orgs, ...updates } = req.body;
    const data = await clients.findOneAndUpdate(clientScope({ _id: req.params.id }, req), updates);
    if (!data) return res.status(404).send('Client not found');
    res.status(201).send('Client updated successfully');
  } catch (error) {
    next(error);
  }
});

// API endpoint to hard delete client by ID (editor only); only allowed if the client is not signed up for events
// REMOVED: authMiddleWare, `orgs: org` / `org: org` (env var) filters, and the unscoped findByIdAndDelete
// ADDED:   requireAuth + requireRole('editor'); withOrg on all three queries; 404 (was 400) when not found
router.delete('/:id', requireAuth, requireRole('editor'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id)) return res.status(404).send('Client not found');
    const client = await clients.findOne(clientScope({ _id: req.params.id }, req));
    if (!client) return res.status(404).send('Client not found');

    // events keep their org in `org` (the default withOrg field)
    const signedUp = await events.find(withOrg({ attendees: req.params.id }, req));
    if (signedUp.length > 0) {
      return res.status(406).send("Client is signed up for events and can't be deleted.");
    }

    const deleted = await clients.findOneAndDelete(clientScope({ _id: req.params.id }, req));
    if (!deleted) return res.status(404).send('Client not found');
    res.status(200).send('Client deleted successfully');
  } catch (error) {
    next(error);
  }
});

// GET clients by zip code for dashboard (this org only)
// REMOVED: the unauthenticated, unscoped aggregate (anyone could read every org's zip counts)
// ADDED:   requireAuth and an org $match (org id cast to ObjectId, since aggregate doesn't auto-cast)
router.get('/byzip', requireAuth, async (req, res, next) => {
  try {
    // aggregate() does not auto-cast like find() does, so convert the token's org id to an ObjectId.
    const match = clientScope({ 'address.zip': { $exists: true, $ne: '' } }, req);
    match.orgs = new mongoose.Types.ObjectId(match.orgs);
    const data = await clients.aggregate([
      { $match: match },
      { $group: { _id: '$address.zip', count: { $sum: 1 } } }
    ]);
    res.json(data);
  } catch (error) {
    next(error);
  }
});

module.exports = router;