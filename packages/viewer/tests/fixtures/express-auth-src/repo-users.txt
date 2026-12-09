const users = new Map([
  ['ada@example.com', { id: 'u1', email: 'ada@example.com', passwordHash: '$2b$10$hash' }],
]);

export async function findByEmail(email) {
  return users.get(email) ?? null;
}
