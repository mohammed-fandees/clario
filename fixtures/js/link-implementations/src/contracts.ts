export interface Repo {
  save(id: number): void;
  remove(id: number): void;
}

export abstract class Notifier {
  abstract send(text: string): void;
}
