/** A flag as a data-attribute value; omitted when unrecorded. */
export function formatBoolean(value: boolean | undefined): string | undefined {
  return value === undefined ? undefined : value ? 'true' : 'false';
}

/** Ids as a comma-separated data-attribute value; omitted when there are none. */
export function formatIds(ids: readonly string[]): string | undefined {
  return ids.length > 0 ? ids.join(',') : undefined;
}
