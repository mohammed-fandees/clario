const express = require('express');
const users = require('./routes/users');
const { asyncHandler } = require('./middleware/async');
const { requireUser } = require('./middleware/auth');

const app = express();

app.use(express.json());
app.use(function timing(req, res, next) {
  req.startedAt = Date.now();
  next();
});
app.use('/users', requireUser, users);
app.use('/posts', require('./routes/posts'));
app.get(
  '/health',
  asyncHandler(async (req, res) => {
    res.send('ok');
  }),
);
require('./routes/legacy')(app);
app.use(function notFound(req, res, next) {
  res.status(404).end();
});
app.use(function onError(err, req, res, next) {
  res.status(500).end();
});

module.exports = app;
