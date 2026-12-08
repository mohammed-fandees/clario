const { connect } = require('./db');
const config = require('./config');
const express = require('express');
const { json } = require('body-parser');

module.exports = function start() {
  connect();
  config.load();
  json();
  return express();
};
