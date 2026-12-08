import express from 'express';
import { requireAuth } from './middleware.js';
import { api } from './routes/api.js';

export const app = express();

app.use(express.json());
app.use('/api', api);
app.get('/health', (req, res) => res.send('ok'));
app.route('/login').post(requireAuth, login);

function login(req, res) {
  res.end();
}
