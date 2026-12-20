require('dotenv').config();
const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (isProd) throw new Error('JWT_SECRET must be set when NODE_ENV=production');
  // Dev/test only: a random secret means tokens are invalidated on every restart.
  jwtSecret = crypto.randomBytes(32).toString('hex');
  if (process.env.NODE_ENV !== 'test') {
    console.warn('[config] JWT_SECRET not set - using a temporary secret (logins reset on restart).');
  }
}

module.exports = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  dbPath: process.env.DB_PATH || './data/briefready.db',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  // Comma-separated list of allowed origins. Empty = same-origin only (no CORS headers).
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === '1',
  maxMessageLength: 20000,
};
