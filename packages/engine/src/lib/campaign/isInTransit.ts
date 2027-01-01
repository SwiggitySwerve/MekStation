/**
 * Whether the company is still on its way on `date`: a journey is recorded and
 * `date` falls before its arrival. The arrival itself is no longer on the way.
 */
export function isInTransit(
  arrivesOn: string | undefined,
  date: Date,
): boolean {
  return arrivesOn !== undefined && date < new Date(arrivesOn);
}
