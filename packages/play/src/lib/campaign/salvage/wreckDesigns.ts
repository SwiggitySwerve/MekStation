/**
 * The designs of beaten enemies, so the campaign day can name and price their
 * wrecks. The day runs at once and cannot read a unit file, so whoever starts
 * one loads the designs first (`loadWreckDesigns`), as it does the star map.
 * Solo settlement reads the designs itself on the server.
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import type { unitNewPrice } from '../maxState/unitNewPrice';
import type { IUnitValueMetadata, SalvageNewPrices } from './salvageEngine';

type EnemyUnit = Pick<
  ICombatOutcome['unitDeltas'][number],
  'unitId' | 'sourceVersion'
> & { readonly unitRef: string };

interface IWreckDesign {
  readonly meta: IUnitValueMetadata;
  readonly price: ReturnType<typeof unitNewPrice>;
}

/** A design's name in salvage: a 'Mech has a variant, a vehicle a model. */
export const wreckName = (design: {
  readonly chassis: string;
  readonly variant?: string;
  readonly model?: string;
}): string =>
  [design.chassis, design.variant ?? design.model].filter(Boolean).join(' ');

const known = new Map<string, IWreckDesign>();

const keyOf = ({ unitRef, sourceVersion }: EnemyUnit): string =>
  `${unitRef}@${sourceVersion ?? ''}`;

const enemies = (outcome: ICombatOutcome): readonly EnemyUnit[] =>
  outcome.unitDeltas.flatMap(({ side, unitId, unitRef, sourceVersion }) =>
    side === GameSide.Opponent && unitRef
      ? [{ unitId, unitRef, sourceVersion }]
      : [],
  );

async function load(unit: EnemyUnit): Promise<void> {
  try {
    // Only a battle with enemies needs these, and pricing reads the catalog.
    const [{ readUnitDesign }, { unitNewPrice }] = await Promise.all([
      import('../maxState/readUnitDesign'),
      import('../maxState/unitNewPrice'),
    ]);
    const design = (await readUnitDesign(unit)) as {
      readonly chassis?: string;
      readonly variant?: string;
      readonly model?: string;
      readonly tonnage?: number;
      readonly techBase?: string;
      readonly unitType?: string;
    } | null;
    const { chassis } = design ?? {};
    if (!design?.tonnage || !chassis) return;
    known.set(keyOf(unit), {
      meta: {
        designation: wreckName({ ...design, chassis }),
        tonnage: design.tonnage,
        techBase: design.techBase,
        unitType: design.unitType,
        unitRef: unit.unitRef,
        unitSource: isCustomCombatReference(unit.unitRef)
          ? 'custom'
          : 'canonical',
      },
      price: unitNewPrice(design),
    });
  } catch (error) {
    logger.warn('Could not read the design of a wreck', {
      unitRef: unit.unitRef,
      error,
    });
  }
}

/**
 * Read the designs these battles need. Null when there is nothing to wait
 * for. It never fails: a design that cannot be read leaves its wreck with the
 * estimate, because a day must not wait for good on a deleted design.
 */
export function loadWreckDesigns(
  outcomes: readonly ICombatOutcome[],
): Promise<void> | null {
  const missing = new Map(
    outcomes
      .flatMap(enemies)
      .filter((unit) => !known.has(keyOf(unit)))
      .map((unit) => [keyOf(unit), unit]),
  );
  return missing.size > 0
    ? Promise.all(Array.from(missing.values(), load)).then(() => undefined)
    : null;
}

/**
 * What salvage asks about the enemies of a battle, as far as it is loaded. The
 * prices a server sent with the battle come first.
 */
export function wreckFacts(outcome: ICombatOutcome): {
  readonly lookup: (unitId: string) => IUnitValueMetadata | null;
  readonly newPrices: SalvageNewPrices;
} {
  const designs = enemies(outcome).flatMap((unit) => {
    const design = known.get(keyOf(unit));
    return design ? [{ unit, design }] : [];
  });
  return {
    lookup: (unitId) =>
      designs.find(({ unit }) => unit.unitId === unitId)?.design.meta ?? null,
    newPrices: {
      ...Object.fromEntries(
        designs.flatMap(({ unit, design: { price } }) =>
          price ? [[unit.unitRef, price]] : [],
        ),
      ),
      ...outcome.opponentNewPrices,
    },
  };
}
