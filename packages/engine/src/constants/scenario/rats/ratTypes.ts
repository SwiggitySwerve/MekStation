import { UnitTypeCategory } from '@/types/scenario';

export { UnitTypeCategory };

export interface IRATEntry {
  /** Canonical unit catalog ID used for adaptation and persisted game refs. */
  readonly sourceUnitId: string;
  readonly chassis: string;
  readonly variant: string;
  readonly designation: string;
  readonly bv: number;
  readonly tonnage: number;
  readonly unitType: UnitTypeCategory;
  readonly weight: number;
  readonly introductionYear?: number;
  /** It dies in vacuum and trace air, as an unsealed IndustrialMech does. */
  readonly needsAir?: true;
}

/**
 * The layout of seed/enemy-factions.json, written by scripts/faction-forces:
 * the factions a player may fight. It is small, so it is imported as it is.
 */
export interface IEnemyFactionsFile {
  readonly notice: readonly string[];
  readonly source: Readonly<Record<string, string>>;
  /** The first and last year the faction forces cover. */
  readonly tableYears: { readonly first: number; readonly last: number };
  readonly factions: readonly IEnemyFaction[];
}

export interface IEnemyFaction {
  readonly code: string;
  /** The name before any change of name. */
  readonly name: string;
  /** Oldest first. */
  readonly nameChanges: readonly {
    readonly year: number;
    readonly name: string;
  }[];
  /** The spans of years it exists in; none for one that always does. */
  readonly yearsActive: readonly {
    readonly start?: number;
    readonly end?: number;
  }[];
}
