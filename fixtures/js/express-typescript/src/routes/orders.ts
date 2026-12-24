import { Router } from 'express';
import { loadOrder } from '../middleware.js';

const router = Router();
const items = Router();
const guards = [checkBody, checkQuota];

router.param('orderId', loadOrder);
router.post('/', guards, createOrder);
router.get(['/:orderId', '/:orderId/summary'], showOrder);
router.use(items);
items.get('/items', listItems);

function checkBody(req, res, next) {
  next();
}
function checkQuota(req, res, next) {
  next();
}
function createOrder(req, res) {}
function showOrder(req, res) {}
function listItems(req, res) {}

export default router;
