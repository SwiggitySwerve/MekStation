/** Live battles number rounds. The replay timeline retains its turn headings. */
function cycleLabel(turn: number, noun: 'Round' | 'Turn'): string {
  return turn === 0 ? 'Deployment' : `${noun} ${turn}`;
}

export const roundLabel = (turn: number): string => cycleLabel(turn, 'Round');
export const turnLabel = (turn: number): string => cycleLabel(turn, 'Turn');

/** For generated durations and rules only. Keep names and authored text intact. */
export function roundWording(text: string): string {
  return text.replace(
    /\b(this|that|next|last|Each|each|After|heat a|end of the|when the|\d+) turn(s?)\b/g,
    '$1 round$2',
  );
}

export function logEndReason(reason: string): string {
  return reason === 'turn_limit' ? 'round limit' : reason.replace(/_/g, ' ');
}
