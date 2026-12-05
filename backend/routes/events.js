// This file contains API endpoints for interacting with the events collection
const express = require("express");
const router = express.Router();
const mongoose = require("mongoose");

// Security middleware
const requireAuth = require("../auth/requireAuth");
const requireRole = require("../auth/requireRole");
const withOrg = require("../auth/withOrg");

// Import data models
const { events, clients } = require("../models/models");

// Require authentication on every event route
router.use(requireAuth);

// Reject tokens without a valid organization
router.use((req, res, next) => {
  if (!req.user.orgId || !mongoose.isValidObjectId(req.user.orgId)) {
    return res.status(401).json({
      error: "Invalid organization"
    });
  }
  next();
});

// GET all events for the user's organization
router.get("/", async (req, res, next) => {
  try {
    const data = await events
      .find(withOrg({}, req))
      .sort({ date: -1 });

    res.json(data);
  } catch (error) {
    next(error);
  }
});

// GET a single event by ID
router.get("/id/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    const data = await events.findOne(
      withOrg({ _id: req.params.id }, req)
    );

    if (!data) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    res.json(data);
  } catch (error) {
    next(error);
  }
});

// GET events based on search query
router.get("/search/", async (req, res, next) => {
  try {
    const dbQuery = {};

    switch (req.query.searchBy) {
      case "name":
        dbQuery.name = {
          $regex: `${req.query.name}`,
          $options: "i"
        };
        break;

      case "date":
        dbQuery.date = req.query.eventDate;
        break;

      default:
        return res.status(400).json({
          error: "Invalid searchBy parameter"
        });
    }

    const data = await events.find(withOrg(dbQuery, req));
    res.json(data);
  } catch (error) {
    next(error);
  }
});

// GET events for which a client is registered
router.get("/client/:id", async (req, res, next) => {
  try {
    const data = await events.find(
      withOrg({ attendees: req.params.id }, req)
    );

    res.json(data);
  } catch (error) {
    next(error);
  }
});

// GET events for which a client is not registered
router.get("/client/:id/not-registered", async (req, res, next) => {
  try {
    const eventsNotRegistered = await events.find(
      withOrg(
        { attendees: { $nin: [req.params.id] } },
        req
      )
    );

    res.json(eventsNotRegistered);
  } catch (error) {
    next(error);
  }
});

// GET attendee details for an event
router.get("/attendees/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    const event = await events.findOne(
      withOrg({ _id: req.params.id }, req)
    );

    if (!event) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    const attendeeIds = event.attendees.map((attendee) =>
      attendee.toString()
    );

    // Clients use the orgs field instead of org
    const attendeeDetails = await clients.find(
      withOrg({ _id: { $in: attendeeIds } }, req, "orgs")
    );

    res.json(attendeeDetails);
  } catch (error) {
    next(error);
  }
});

// GET all events for a given service
router.get("/service/:id", async (req, res, next) => {
  try {
    const eventsWithService = await events
      .find(
        withOrg(
          { services: { $in: [req.params.id] } },
          req
        )
      )
      .select({ _id: 1, name: 1, date: 1, address: { line1: 1 } })
      .lean();

    res.json(eventsWithService);
  } catch (error) {
    next(error);
  }
});

// POST a new event (editor only)
router.post("/", requireRole("editor"), async (req, res, next) => {
  try {
    const { name, services, date, address, description } = req.body;

    // Organization comes from the authenticated user
    const newEvent = {
      name,
      services,
      date,
      address,
      description,
      attendees: [],
      org: req.user.orgId
    };

    await events.create(newEvent);

    res.status(200).send("New event created successfully");
  } catch (error) {
    next(error);
  }
});

// PUT update an event (editor only)
router.put("/update/:id", requireRole("editor"), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    // Only allow editable event fields
    const allowedFields = [
      "name",
      "services",
      "date",
      "address",
      "description"
    ];

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    const data = await events.findOneAndUpdate(
      withOrg({ _id: req.params.id }, req),
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!data) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    res.status(200).send("Event updated successfully");
  } catch (error) {
    next(error);
  }
});

// PUT register a client for an event (editor only)
router.put("/register", requireRole("editor"), async (req, res, next) => {
  try {
    const eventId = req.query.event;
    const clientId = req.query.client;

    // Validate event and client IDs
    if (
      typeof eventId !== "string" ||
      typeof clientId !== "string" ||
      !mongoose.isValidObjectId(eventId) ||
      !mongoose.isValidObjectId(clientId)
    ) {
      return res.status(404).json({
        error: "Event or client not found"
      });
    }

    // Both records must belong to the user's organization
    const event = await events.findOne(
      withOrg({ _id: eventId }, req)
    );

    const client = await clients.findOne(
      withOrg({ _id: clientId }, req, "orgs")
    );

    if (!event || !client) {
      return res.status(404).json({
        error: "Event or client not found"
      });
    }

    // Atomically add the attendee only if not already registered
    const updatedEvent = await events.findOneAndUpdate(
      withOrg(
        {
          _id: eventId,
          attendees: { $ne: clientId }
        },
        req
      ),
      { $addToSet: { attendees: clientId } },
      { new: true }
    );

    if (!updatedEvent) {
      const existingEvent = await events.findOne(
        withOrg({ _id: eventId }, req)
      );

      if (!existingEvent) {
        return res.status(404).json({
          error: "Event or client not found"
        });
      }

      return res.status(200).json({
        message: "Already registered"
      });
    }

    res.status(200).send("Client added to event");
  } catch (error) {
    next(error);
  }
});

// PUT deregister a client from an event (editor only)
router.put("/deregister", requireRole("editor"), async (req, res, next) => {
  try {
    const eventId = req.query.event;
    const clientId = req.query.client;

    // Validate event and client IDs
    if (
      typeof eventId !== "string" ||
      typeof clientId !== "string" ||
      !mongoose.isValidObjectId(eventId) ||
      !mongoose.isValidObjectId(clientId)
    ) {
      return res.status(404).json({
        error: "Event or client not found"
      });
    }

    // Both records must belong to the user's organization
    const event = await events.findOne(
      withOrg({ _id: eventId }, req)
    );

    const client = await clients.findOne(
      withOrg({ _id: clientId }, req, "orgs")
    );

    if (!event || !client) {
      return res.status(404).json({
        error: "Event or client not found"
      });
    }

    // Only remove the client if currently registered
    const updatedEvent = await events.findOneAndUpdate(
      withOrg(
        {
          _id: eventId,
          attendees: clientId
        },
        req
      ),
      { $pull: { attendees: clientId } },
      { new: true }
    );

    if (!updatedEvent) {
      const existingEvent = await events.findOne(
        withOrg({ _id: eventId }, req)
      );

      if (!existingEvent) {
        return res.status(404).json({
          error: "Event or client not found"
        });
      }

      return res.status(200).json({
        message: "Not registered"
      });
    }

    res.status(200).send("Client deregistered with event");
  } catch (error) {
    next(error);
  }
});

// DELETE an event by ID (editor only)
router.delete("/:id", requireRole("editor"), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    const data = await events.findOne(
      withOrg({ _id: req.params.id }, req)
    );

    if (!data) {
      return res.status(404).json({
        error: "Event not found"
      });
    }

    // Only delete events without attendees
    if (data.attendees.length !== 0) {
      return res.status(400).json({
        error: "Event has attendees and can't be deleted."
      });
    }

    const deletedEvent = await events.findOneAndDelete(
      withOrg(
        {
          _id: req.params.id,
          attendees: { $size: 0 }
        },
        req
      )
    );

    if (!deletedEvent) {
      const existingEvent = await events.findOne(
        withOrg({ _id: req.params.id }, req)
      );

      if (existingEvent) {
        return res.status(400).json({
          error: "Event has attendees and can't be deleted."
        });
      }

      return res.status(404).json({
        error: "Event not found"
      });
    }

    res.status(200).send("Event deleted successfully");
  } catch (error) {
    next(error);
  }
});

// GET event attendance for the past two months
router.get("/attendance", async (req, res, next) => {
  try {
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

    const data = await events
      .find(
        withOrg(
          { date: { $gte: twoMonthsAgo } },
          req
        )
      )
      .sort({ date: 1 });

    res.json(data);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
