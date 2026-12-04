// Route tests for S1 on /services: auth, editor role, and org isolation.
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

// --- viewer can read, but gets 403 on writes ------------------------------------
test('viewer can list, get, and search services', async () => {
  assert.strictEqual((await call('GET', '/', { role: 'viewer' })).status, 200);
  assert.strictEqual((await call('GET', `/id/${SVC_A}`, { role: 'viewer' })).status, 200);
  assert.strictEqual(
    (await call('GET', '/search?searchBy=name&name=food', { role: 'viewer' })).status,
    200
  );
});

for (const [method, path] of allRoutes.filter(([m]) => m !== 'GET')) {
  test(`viewer ${method} ${path} -> 403 and nothing changes`, async () => {
    const res = await call(method, path, { role: 'viewer', body: { name: 'Hacked' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(calls.length, 0, 'database must not be touched');
  });
}

// --- editor can write in their own org -------------------------------------------
test('editor can create, update, and delete a service in their org', async () => {
  let res = await call('POST', '/', {
    role: 'editor',
    body: { name: 'Tutoring', description: 'Homework help', status: 'Active' }
  });
  assert.strictEqual(res.status, 200);
  const created = db.find((d) => d.name === 'Tutoring');
  assert.strictEqual(String(created.org), ORG_A);

  res = await call('PUT', `/update/${SVC_A}`, { role: 'editor', body: { status: 'Inactive' } });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(db.find((d) => d._id === SVC_A).status, 'Inactive');

  res = await call('DELETE', `/${SVC_A}`, { role: 'editor' });
  assert.strictEqual(res.status, 200);
  assert.ok(!db.some((d) => d._id === SVC_A));
});

test('editor cannot delete a service that an event in their org uses', async () => {
  eventsDb.push({ _id: 'e1', services: [SVC_A], org: ORG_A });
  const res = await call('DELETE', `/${SVC_A}`, { role: 'editor' });
  assert.strictEqual(res.status, 400);
  assert.ok(db.some((d) => d._id === SVC_A));
});

// --- org isolation ---------------------------------------------------------------
test('list and search only return the caller org services', async () => {
  const list = await (await call('GET', '/', { role: 'viewer' })).json();
  assert.deepStrictEqual(list.map((s) => s._id), [SVC_A]);

  const found = await (
    await call('GET', '/search?searchBy=name&name=food', { role: 'viewer' })
  ).json();
  assert.deepStrictEqual(found.map((s) => s._id), [SVC_A]);
});

test('a service from another org is not accessible (read, update, delete -> 404)', async () => {
  assert.strictEqual((await call('GET', `/id/${SVC_B}`, { role: 'editor' })).status, 404);
  assert.strictEqual(
    (await call('PUT', `/update/${SVC_B}`, { role: 'editor', body: { name: 'Mine now' } })).status,
    404
  );
  assert.strictEqual((await call('DELETE', `/${SVC_B}`, { role: 'editor' })).status, 404);
  const svcB = db.find((d) => d._id === SVC_B);
  assert.strictEqual(svcB.name, 'Food Bank', 'other org service must be unchanged');
});

// --- org never comes from the body or URL ------------------------------------------
test('create ignores an org in the body and uses the JWT org', async () => {
  await call('POST', '/', { role: 'editor', body: { name: 'Sneaky', org: ORG_B } });
  assert.strictEqual(String(db.find((d) => d.name === 'Sneaky').org), ORG_A);
});

test('update cannot move a service to another org through the body', async () => {
  const res = await call('PUT', `/update/${SVC_A}`, {
    role: 'editor',
    body: { name: 'Moved', org: ORG_B, _id: SVC_B }
  });
  assert.strictEqual(res.status, 201);
  const [, , update] = calls.find(([name]) => name === 'findOneAndUpdate');
  assert.ok(!('org' in update) && !('_id' in update), 'org/_id must not reach the update');
  assert.strictEqual(String(db.find((d) => d.name === 'Moved').org), ORG_A);
});

test('an org in the query string cannot widen a search', async () => {
  const res = await call('GET', `/search?searchBy=name&name=food&org=${ORG_B}`, { role: 'viewer' });
  const found = await res.json();
  assert.deepStrictEqual(found.map((s) => s._id), [SVC_A]);
});

test('every database filter is scoped to the JWT org', async () => {
  await call('GET', '/', { role: 'editor' });
  await call('GET', `/id/${SVC_A}`, { role: 'editor' });
  await call('GET', '/search?searchBy=description&description=food', { role: 'editor' });
  await call('PUT', `/update/${SVC_A}`, { role: 'editor', body: { name: 'x' } });
  await call('DELETE', `/${SVC_A}`, { role: 'editor' });
  const filters = calls.filter(([name]) => name !== 'create').map(([, f]) => f);
  assert.ok(filters.length >= 6);
  for (const f of filters) assert.strictEqual(String(f.org), ORG_A);
});

// --- malformed ids ------------------------------------------------------------------
test('a malformed id returns 404 instead of a server error', async () => {
  assert.strictEqual((await call('GET', '/id/not-an-id', { role: 'viewer' })).status, 404);
  assert.strictEqual(
    (await call('PUT', '/update/not-an-id', { role: 'editor', body: { name: 'x' } })).status,
    404
  );
  assert.strictEqual((await call('DELETE', '/not-an-id', { role: 'editor' })).status, 404);
});
