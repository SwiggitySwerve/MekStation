/**
 * Typed access to `IDayEvent.data` for the campaign day processors.
 */

/**
 * Narrow an unknown event-payload value to a `Record<string, unknown>`
 * for the campaign processor pipeline. The `IDayEvent.data` field is
 * intentionally typed permissively so processors can stash arbitrary
 * details on events; this helper provides the narrowing point used at
 * the boundary between processor producers (which dump structured data
 * into the event stream) and consumers that read keyed properties.
 *
 * Returns an empty record for `null`, non-object, or array inputs so
 * downstream property access never throws on bad data.
 */
export function asEventDataRecord(data: unknown): Record<string, unknown> {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return {};
  }
  return data as Record<string, unknown>;
}

/**
 * Narrow an unknown event-payload value to a specific shape `T`.
 *
 * Used by the legacy `convertToLegacyDayReport` adapter in
 * `dayAdvancement.ts`, which reads typed event-data shapes (e.g.
 * `HealedPersonEvent`, `DailyCostBreakdown`) back out of the generic
 * `IDayEvent.data` field. Callers are responsible for knowing the event
 * type they are reading — this helper exists purely to centralise the
 * single cast site so it can be replaced wholesale once the event-data
 * generics are tightened.
 */
export function asEventDataShape<T>(data: unknown): T {
  return data as T;
}
