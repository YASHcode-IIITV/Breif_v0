const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { analyzeMessage } = require('../analyzer');
const { validate, analyzeBody } = require('../validate');

const router = express.Router();

const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.isProd ? 60 : 10000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

// Stateless and public: nothing is stored.
router.post('/', limiter, validate(analyzeBody), (req, res) => {
  res.json(analyzeMessage(req.body.message));
});

module.exports = router;
