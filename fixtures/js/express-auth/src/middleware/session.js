import { verifyToken } from '../lib/token.js';

export function requireUser(req, res, next) {
  const header = req.headers.authorization ?? '';
  const payload = verifyToken(header.replace('Bearer ', ''));
  if (!payload) return res.status(401).end();
  req.user = { id: payload.sub };
  next();
}
