/** On an encounter update: the page's id and its number of updates sent. */
export const EDIT_ORDER_HEADER = 'x-edit-order';

export function encounterPath(id: string): string {
  return `/api/encounters/${encodeURIComponent(id)}`;
}
