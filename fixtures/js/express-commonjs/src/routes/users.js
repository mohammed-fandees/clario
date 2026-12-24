const { Router } = require('express');
const controller = require('../controllers/users');
const { requireRole } = require('../middleware/auth');

const router = Router();

router.route('/').get(controller.list).post(requireRole('admin'), controller.create);

module.exports = router;
