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

export const RANK_COUNT = 51;

export function createEmptyRank(): IRank {
  return { names: {}, officer: false, payMultiplier: 1.0 };
}

export function createRanks(
  populatedRanks: Record<number, IRank>,
): readonly IRank[] {
  const ranks: IRank[] = [];
  for (let i = 0; i < RANK_COUNT; i++) {
    ranks.push(populatedRanks[i] ?? createEmptyRank());
  }
  return Object.freeze(ranks);
}
