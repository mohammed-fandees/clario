import { PrismaClient } from '@prisma/client';
import express from 'express';
import { useState } from 'react';
import { client } from './client.js';

const app = express();
const prisma = new PrismaClient();
const local = { rows: [] };

export async function users() {
  return prisma.user.findMany();
}

export async function shared() {
  return client.send('hello');
}

export function start() {
  app.listen(3000);
}

export function state() {
  const [, setCount] = useState(0);
  setCount(1);
}

export function plain() {
  local.rows.push(1);
}
