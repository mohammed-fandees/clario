const { asyncHandler } = require('../middleware/async');

exports.list = asyncHandler(async (req, res) => {
  res.json([]);
});

const create = asyncHandler(async (req, res) => {
  res.status(201).end();
});

exports.create = create;
