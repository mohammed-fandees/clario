import { Command } from 'commander';
import { reset } from './commands.js';

export const admin = new Command('admin');

admin.command('reset').action(reset);
