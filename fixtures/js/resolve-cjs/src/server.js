const path = require('path');
const { connect } = require('./db');
const db = require('./db.js');
const load = require('./config').load;
const express = require('express');

module.exports = function start() {
  return [path, connect, db, load, express];
};
