export class Bus {
  on(event, handler) {
    return [event, handler];
  }

  emit(event, payload) {
    return [event, payload];
  }
}

export const bus = new Bus();
