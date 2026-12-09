import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET;

export const signToken = (payload) => jwt.sign(payload, SECRET, { expiresIn: '1h' });

export function verifyToken(token) {
  try {
    return jwt.verify(token, SECRET);
  } catch {
    return null;
  }
}
