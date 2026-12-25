/** A saved day as the campaign pages write it in the tests' browser. */
export const shownDate = (iso: string): string =>
  new Date(iso.slice(0, 10)).toLocaleDateString('en-US', { timeZone: 'UTC' });
