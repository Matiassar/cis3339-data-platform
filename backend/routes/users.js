// This file contains all API endpoints for interacting with the "users" collection in the MongoDB database

const express = require('express');
const router = express.Router();

// Import bcrypt for comparing passwords
const bcrypt = require('bcrypt');

// Import JWT for creating authentication tokens
const jwt = require('jsonwebtoken');

// Import users data model schema
const { users } = require('../models/models');

const org = process.env.ORG_ID;

// API endpoint to handle login
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};

    // Validate required login fields
    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      !username.trim() ||
      !password
    ) {
      return res.status(400).json({
        error: 'Username and password are required'
      });
    }

    const user = await users.findOne({
      username: username,
      org: org
    });

    if (!user) {
      return res.status(400).json({
        error: 'Invalid username or password'
      });
    }

    const isMatch = await bcrypt.compare(
      password,
      user.password
    );

    if (!isMatch) {
      return res.status(400).json({
        error: 'Invalid username or password'
      });
    }

    const payload = {
      name: user.name,
      role: user.role,
      orgId: user.org
    };

    // Token expires in 30 days
    const token = jwt.sign(
      payload,
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({ token });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
