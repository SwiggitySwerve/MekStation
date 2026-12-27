import type { IPrisoner } from '@/types/campaign/Prisoner';

/** `count` Kurita captives of `contract-1`, their ids numbered after `prefix`. */
export function held(
  count: number,
  over: Partial<IPrisoner> = {},
  prefix = 'prisoner',
): IPrisoner[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    name: `Captive ${index}`,
    faction: 'Kurita',
    gunnery: 4,
    piloting: 5,
    capturedOn: '3025-01-01',
    matchId: 'match-old',
    contractId: 'contract-1',
    willingToDefect: false,
    ...over,
  }));
}
