/** A game number with a plus sign when positive; zero stays unsigned. */
export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
