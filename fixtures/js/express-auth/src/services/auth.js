import bcrypt from 'bcrypt';
import { log } from '../lib/logger.js';
import { signToken } from '../lib/token.js';
import { findByEmail } from '../repo/users.js';

export class AuthService {
  #sessions = new Map();

  async login(email, password) {
    const user = await findByEmail(email);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      log('warn', `failed login for ${email}`);
      throw new Error('Invalid credentials');
    }
    const token = signToken({ sub: user.id });
    this.#sessions.set(user.id, token);
    return token;
  }

  logout(userId) {
    this.#sessions.delete(userId);
  }
}
