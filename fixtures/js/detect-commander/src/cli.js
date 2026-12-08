import { program } from 'commander';
import { add, list } from './commands.js';

program.name('todo');
program.command('add <title>').description('Add a task').action(add);
program.command('list').action(list);
program.command('clear').action(() => {});
program.parse();
