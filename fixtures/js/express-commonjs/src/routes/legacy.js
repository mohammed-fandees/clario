module.exports = (app) => {
  app.get('/legacy', (req, res) => res.end());
};
