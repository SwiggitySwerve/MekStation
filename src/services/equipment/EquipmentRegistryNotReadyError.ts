/**
 * Thrown when a read that needs equipment definitions runs before the
 * equipment registry hydrates. An answer then would be a silent 0, so callers
 * gate on `useEquipmentRegistry().isReady` and show "unavailable" instead.
 */
export class EquipmentRegistryNotReadyError extends Error {
  constructor(operation: string) {
    super(`Equipment registry is not ready: ${operation} needs equipment data`);
    this.name = 'EquipmentRegistryNotReadyError';
  }
}
