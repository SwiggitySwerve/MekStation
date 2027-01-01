/** A separate action cannot change the campaign until the day stands or rolls back. */
export function dayAdvanceRefusal(inFlight: boolean): string | undefined {
  return inFlight
    ? 'Wait for the campaign clock to finish advancing.'
    : undefined;
}
