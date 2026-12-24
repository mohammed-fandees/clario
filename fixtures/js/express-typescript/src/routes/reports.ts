import { Router } from 'express';

export function createReportsRouter() {
  const router = Router();
  router.get('/daily', daily);
  return router;
}

function daily(req, res) {}
