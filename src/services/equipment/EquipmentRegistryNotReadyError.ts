/**
 * Thrown when a read that needs equipment data runs before the equipment
 * registry is ready (heat, a library save, a restore). An answer then would
 * be a silent 0 or a lossy write; callers gate on readiness and show
 * "unavailable" instead.
 *
 * It lives beside the registry, the readiness owner, and imports nothing, so
 * any layer can throw or catch it without loading the calculators.
 */
export class EquipmentRegistryNotReadyError extends Error {
  constructor(operation: string, cause?: Error | null) {
    super(
      cause
        ? `Equipment registry is not ready: ${operation} needs weapon data (${cause.message})`
        : `Equipment registry is not ready: ${operation} needs weapon data`,
    );
    this.name = 'EquipmentRegistryNotReadyError';
    if (cause) {
      this.cause = cause;
    }
  }
}
