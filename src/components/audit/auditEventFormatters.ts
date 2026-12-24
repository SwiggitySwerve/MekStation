const NAMES: Readonly<Record<string, string>> = {
  PendingOutcomeAdded: 'Battle Result Waiting',
};
const INITIALS = /\b(?:xp|psr|ams|emp|vtol)\b/gi;

/**
 * What kind of event it is, in words: "initiative_order_set" and
 * "InitiativeOrderSet" both read "Initiative Order Set".
 */
export function formatAuditEventType(type: string): string {
  return (
    NAMES[type] ??
    type
      .replace(/^(?:campaign|game|meta)\./, '')
      .replace(/([a-z])(?=[A-Z])/g, '$1 ')
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase())
      .replace(INITIALS, (word) => word.toUpperCase())
  );
}

const WHEN = { hour: '2-digit', minute: '2-digit' } as const;
const DAY = { month: 'short', day: 'numeric', year: 'numeric' } as const;

/** The clock on the wall when something was written. */
export function formatAuditTime(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString('en-US', WHEN);
}

/** The same with its day. */
export function formatAuditTimestamp(timestamp: string): string {
  return new Date(timestamp).toLocaleString('en-US', { ...DAY, ...WHEN });
}

/** A campaign day ("3025-01-25") or the day of a timestamp: "Jan 25, 3025". */
export function formatAuditDay(date: string): string {
  return new Date(date).toLocaleDateString('en-US', {
    ...DAY,
    // A campaign day has no hour, so no time zone may move it.
    ...(date.includes('T') ? {} : { timeZone: 'UTC' }),
  });
}
