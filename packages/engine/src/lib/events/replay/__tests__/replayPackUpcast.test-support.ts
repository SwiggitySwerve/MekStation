import type { ReplaySchemaRegistry } from '../ReplaySchemaRegistry';

import { UnsupportedReplayHistoryError } from '../ReplaySchemaRegistry';

export type MutablePayload = Record<string, unknown>;

export const clone = (value: unknown): MutablePayload =>
  JSON.parse(JSON.stringify(value)) as MutablePayload;

/** The typed code `registry` refuses a v1 payload with; null if it takes it. */
export function upcastCode(
  registry: ReplaySchemaRegistry,
  eventType: string,
  payload: unknown,
): string | null {
  try {
    registry.upcast(eventType, 1, payload);
  } catch (error) {
    if (error instanceof UnsupportedReplayHistoryError) return error.code;
    throw error;
  }
  return null;
}
