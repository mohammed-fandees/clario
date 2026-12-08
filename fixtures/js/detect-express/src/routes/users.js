import express from 'express';

export const users = express.Router();

users.get('/', listUsers);
users.delete('/:id', async (req, res) => {
  res.status(204).end();
});

export function listUsers(req, res) {
  res.json([]);
}
