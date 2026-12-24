import { Notifier, type Repo } from './contracts.ts';

export class SqlRepo implements Pick<Repo, 'save'> {
  save(id: number) {
    return id;
  }
}

export class MemoryRepo implements Repo {
  save(id: number) {
    return id;
  }
  remove = undefined as never;
}

export class Mail extends Notifier {
  send(text: string) {
    return text;
  }
}

export class LoudMail extends Mail {
  override send(text: string) {
    return text.toUpperCase();
  }
}
