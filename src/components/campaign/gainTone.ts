/** Green for a gain, red for a loss, plain at zero. */
export function gainTone(value: number): string {
  if (value === 0) return 'text-text-theme-secondary';
  return value > 0 ? 'text-emerald-400' : 'text-red-400';
}
