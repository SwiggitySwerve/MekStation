/**
 * Frame reading for the packs that forward a delivered frame twice under one
 * sequence number.
 */

export type WireFrame = Record<string, unknown>;

/** The frame as an object, or null when it is not a JSON object. */
export function parseFrame(message: unknown): WireFrame | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(message));
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as WireFrame)
    : null;
}

/** A twin of one delivered frame: same sequence, different event identity. */
export function collidingFrame(frame: WireFrame): string | null {
  const event = objectField(frame, 'event');
  const eventId = event === null ? null : stringField(event, 'id');
  return eventId === null
    ? null
    : JSON.stringify({
        ...frame,
        event: { ...event, id: `collision-${eventId}` },
      });
}

/** The named field when it is a plain object, else null. */
export function objectField(value: WireFrame, key: string): WireFrame | null {
  const field = value[key];
  return typeof field === 'object' && field !== null && !Array.isArray(field)
    ? (field as WireFrame)
    : null;
}

/** The named field when it is a non-empty string, else null. */
export function stringField(value: WireFrame, key: string): string | null {
  const field = value[key];
  return typeof field === 'string' && field.length > 0 ? field : null;
}
