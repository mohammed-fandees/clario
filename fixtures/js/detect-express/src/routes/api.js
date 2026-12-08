import { Router } from 'express';
import { users } from './users.js';

export const api = Router();

api.use('/users/', users);
