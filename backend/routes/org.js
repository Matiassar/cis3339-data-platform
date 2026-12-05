// This file contains API endpoints for interacting with the "org" collection in MongoDB database

const express = require('express');
const router = express.Router();

require('dotenv').config();

// Importing data model schemas
const { orgs } = require('../models/models');

// API endpoint to get the configured organization
router.get('/', async (req, res, next) => {
  try {
    const data = await orgs.findOne({
      _id: process.env.ORG_ID
    });

    if (!data) {
      return res.status(404).json({
        error: 'Organization not found'
      });
    }

    res.json(data.name);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
