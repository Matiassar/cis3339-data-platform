// Route tests for S1 on /services: auth and editor role (org isolation tests come next).
// The mongoose models are replaced with in-memory stubs, so no database is needed.
//   run with:  npm test   (from the backend folder)
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test-secret';

const models = require('../models/models');
const servicesRouter = require('../routes/services');

const ORG_A = new mongoose.Types.ObjectId().toString();
const ORG_B = new mongoose.Types.ObjectId().toString();
const SVC_A = new mongoose.Types.ObjectId().toString(); // belongs to org A
const SVC_B = new mongoose.Types.ObjectId().toString(); // belongs to org B

let db; // in-memory "services" collection
let eventsDb; // in-memory "events" collection
let calls; // filters each stub was called with

// Tiny matcher for the filters the routes build: plain equality, plus { $regex } on strings
function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => {
    if (cond && typeof cond === 'object' && '$regex' in cond) {
      return new RegExp(cond.$regex, cond.$options).test(doc[key] ?? '');
    }
    if (Array.isArray(doc[key])) return doc[key].map(String).includes(String(cond));
    return String(doc[key]) === String(cond);
  });
}

function stubModels() {
  models.services.find = (filter) => {
    calls.push(['find', filter]);
    const result = db.filter((d) => matches(d, filter));
    const p = Promise.resolve(result);
    p.sort = () => p; // services.find(...).sort(...) is used by GET /
    return p;
  };
  models.services.findOne = async (filter) => {
    calls.push(['findOne', filter]);
    return db.find((d) => matches(d, filter)) || null;
  };
  models.services.create = async (doc) => {
    calls.push(['create', doc]);
    const saved = { _id: new mongoose.Types.ObjectId().toString(), ...doc };
    db.push(saved);
    return saved;
  };
  models.services.findOneAndUpdate = async (filter, update) => {
    calls.push(['findOneAndUpdate', filter, update]);
    const doc = db.find((d) => matches(d, filter));
    if (!doc) return null;
    const before = { ...doc };
    Object.assign(doc, update);
    return before;
  };
  models.services.findOneAndDelete = async (filter) => {
    calls.push(['findOneAndDelete', filter]);
    const i = db.findIndex((d) => matches(d, filter));
    return i === -1 ? null : db.splice(i, 1)[0];
  };
  models.events.find = async (filter) => {
    calls.push(['events.find', filter]);
    return eventsDb.filter((d) => matches(d, filter));
  };
}

let server;
let base;

before(async () => {
  stubModels();
  const app = express();
  app.use(express.json());
  app.use('/services', servicesRouter);
  app.use((err, req, res, next) => res.status(500).send(err.message));
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/services`;
});

after(() => server.close());

beforeEach(() => {
  calls = [];
  db = [
    { _id: SVC_A, name: 'Food Pantry', description: 'Org A food', status: 'Active', org: ORG_A },
    { _id: SVC_B, name: 'Food Bank', description: 'Org B food', status: 'Active', org: ORG_B }
  ];
  eventsDb = [];
});

const token = (role, orgId = ORG_A) =>
  jwt.sign({ name: role, role, orgId }, process.env.JWT_SECRET);

function call(method, path, { role, orgId, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${token(role, orgId)}`;
  return fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
}

// --- requireAuth on every route ------------------------------------------------
const allRoutes = [
  ['GET', '/'],
  ['GET', `/id/${SVC_A}`],
  ['GET', '/search?searchBy=name&name=food'],
  ['POST', '/'],
  ['PUT', `/update/${SVC_A}`],
  ['DELETE', `/${SVC_A}`]
];

for (const [method, path] of allRoutes) {
  test(`${method} ${path} without a token -> 401`, async () => {
    const res = await call(method, path, { body: method === 'GET' ? undefined : { name: 'x' } });
    assert.strictEqual(res.status, 401);
    assert.strictEqual(calls.length, 0, 'database must not be touched');
  });
}

// --- viewer gets 403 on writes ------------------------------------------------
for (const [method, path] of allRoutes.filter(([m]) => m !== 'GET')) {
  test(`viewer ${method} ${path} -> 403 and nothing changes`, async () => {
    const res = await call(method, path, { role: 'viewer', body: { name: 'Hacked' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(calls.length, 0, 'database must not be touched');
  });
}
