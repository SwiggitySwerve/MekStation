/**
 * Tech-hours as text, to one decimal at most. Hours are points times a
 * fraction, so the saved number can read 1.4000000000000001.
 */
export function formatTechHours(hours: number): string {
  return String(Number(hours.toFixed(1)));
}
