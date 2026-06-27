import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { query } from './db.js';

// No hardcoded fallback secret: a publicly-known default lets anyone forge admin tokens.
let JWT_SECRET = process.env.JWT_SECRET;
const SALT_ROUNDS = 10;

if (!JWT_SECRET) {
  // Generate a strong random secret for this process. Tokens won't persist across
  // restarts until JWT_SECRET is set in .env — set it there for stable sessions.
  JWT_SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('⚠️  JWT_SECRET not set — generated a random secret for this run. Set JWT_SECRET in .env so logins persist across restarts.');
} else {
  console.log('🔐 JWT_SECRET present: true');
}

export async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const payload = token ? verifyToken(token) : null;
  
  
  if (!payload) {
    // No mock-auth fallback: previously a missing DATABASE_URL turned every
    // request into a super-admin. Always require a valid token instead.
    return res.status(401).json({ error: 'Unauthorized' });
  }
  req.user = payload;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }
  next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user?.isSuperAdmin) {
    return res.status(403).json({ error: 'Super admin only' });
  }
  next();
}
