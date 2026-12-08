export class Store {
  constructor(name) {
    this.name = name;
    this.reset();
  }

  reset() {
    this.items = [];
  }

  async save(item) {
    this.items.push(item);
    return item;
  }
}
