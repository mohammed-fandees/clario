function requireUser(req, res, next) {
  req.user = readToken(req);
  next();
}

const requireRole = (role) => (req, res, next) => {
  if (!req.user.roles.includes(role)) return res.status(403).end();
  next();
};

function readToken(req) {
  return req.headers.authorization;
}

module.exports = { requireUser, requireRole };
