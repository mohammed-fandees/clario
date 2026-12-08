import { Router } from 'express';
import { requireUser } from '../middleware/session.js';
import { AuthService } from '../services/auth.js';

export const router = Router();
const auth = new AuthService();

router.post('/auth/login', async (req, res) => {
  const token = await auth.login(req.body.email, req.body.password);
  res.json({ token });
});

router.post('/auth/logout', requireUser, (req, res) => {
  auth.logout(req.user.id);
  res.status(204).end();
});
