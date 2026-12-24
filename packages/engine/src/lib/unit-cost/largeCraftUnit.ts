/** What a small craft, DropShip, JumpShip, WarShip or station file says. */
export interface ILargeCraftUnit {
  readonly unitType: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly year: number;
  readonly originalBuildYear?: number;
  readonly motionType?: string;
  readonly designType?: string;
  readonly componentTechBases?: {
    readonly chassis?: string;
    readonly armor?: string;
  };
  readonly movement?: { readonly safeThrust?: number };
  readonly fuel?: number;
  readonly structuralIntegrity?: number;
  readonly heatSinks?: { readonly type: string; readonly count: number };
  readonly armor?: {
    readonly type: string;
    readonly byArc?: Readonly<Record<string, number>>;
  };
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
  readonly transporters?: readonly string[];
  readonly crew?: number;
  readonly passengers?: number;
  readonly escapePods?: number;
  readonly lifeBoats?: number;
  readonly collarType?: number;
  readonly driveCoreType?: number;
  readonly jumpRange?: number;
  readonly hasLFBattery?: boolean;
  readonly hasHPG?: boolean;
  readonly isModular?: boolean;
  readonly gravDecks?: readonly number[];
}

export type NumberFact =
  | 'crew'
  | 'passengers'
  | 'escapePods'
  | 'lifeBoats'
  | 'fuel'
  | 'structuralIntegrity'
  | 'collarType'
  | 'driveCoreType';

/** A number the price needs; one the file lacks is named. */
export function fact(
  unit: ILargeCraftUnit,
  name: NumberFact,
  unpriced: Set<string>,
): number {
  const value = unit[name];
  if (value === undefined) unpriced.add(name);
  return value ?? 0;
}

export const isClanChassis = (unit: ILargeCraftUnit): boolean =>
  (unit.componentTechBases?.chassis ?? unit.techBase) === 'CLAN';

/** common/cost/*CostCalculator.java: 6000 a double heat sink, 2000 a single. */
export function heatSinkCost(
  unit: ILargeCraftUnit,
  unpriced: Set<string>,
): number {
  if (!unit.heatSinks) unpriced.add('heat sinks');
  const each = /double/i.test(unit.heatSinks?.type ?? '') ? 6_000 : 2_000;
  return each * (unit.heatSinks?.count ?? 0);
}
