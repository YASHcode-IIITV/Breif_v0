const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const config = require('./src/config');
require('./src/db'); // initialises schema

function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // index.html uses inline <style>/<script> and a data: SVG background.
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  }));
  if (config.corsOrigins.length) app.use(cors({ origin: config.corsOrigins }));
  app.use(compression());
  app.use(express.json({ limit: '200kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));
  app.use('/api/auth', require('./src/routes/auth'));
  app.use('/api/analyze', require('./src/routes/analyze'));
  app.use('/api/briefs', require('./src/routes/briefs'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, 'public')));

  // Error handler (malformed JSON, payload too large, unexpected errors)
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });
  return app;
}


if (require.main === module) {
  const PORT = Number(process.env.PORT || config.port || 8080);

  createApp().listen(PORT, '0.0.0.0', () => {
    console.log(`BriefReady running on port ${PORT}`);
  });
}

module.exports = { createApp };
