export enum Profession {
  MEKWARRIOR = 'mekwarrior',
  AEROSPACE = 'aerospace',
  VEHICLE = 'vehicle',
  NAVAL = 'naval',
  INFANTRY = 'infantry',
  TECH = 'tech',
  MEDICAL = 'medical',
  ADMINISTRATOR = 'administrator',
  CIVILIAN = 'civilian',
}

export interface IRank {
  readonly names: Partial<Record<Profession, string>>;
  readonly officer: boolean;
  readonly payMultiplier: number;
}

export interface IRankSystem {
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly type: 'default' | 'custom' | 'campaign';
  readonly ranks: readonly IRank[];
  readonly officerCut: number;
}

export const RANK_TIERS = {
  ENLISTED_MIN: 0,
  ENLISTED_MAX: 20,
  WARRANT_MIN: 21,
  WARRANT_MAX: 30,
  OFFICER_MIN: 31,
  OFFICER_MAX: 50,
  TOTAL: 51,
} as const;

export function createEmptyRank(): IRank {
  return { names: {}, officer: false, payMultiplier: 1.0 };
}

export function createRanks(
  populatedRanks: Record<number, IRank>,
): readonly IRank[] {
  const ranks: IRank[] = [];
  for (let i = 0; i < RANK_TIERS.TOTAL; i++) {
    ranks.push(populatedRanks[i] ?? createEmptyRank());
  }
  return Object.freeze(ranks);
}
