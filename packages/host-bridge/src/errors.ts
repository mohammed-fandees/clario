export type HostBridgeErrorCode = 'not-found' | 'unavailable' | 'invalid';

export class HostBridgeError extends Error {
  override readonly name = 'HostBridgeError';

  constructor(
    readonly code: HostBridgeErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
