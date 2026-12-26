/**
 * A saved vehicle or fighter in a Solo campaign, fighter control rolls included. The same seeded campaign is
 * played with the catalog unit and with the editor's saved copy of it: the
 * first battle damages it, settlement records the damage, and the next battle
 * opens with that damage. The saved copy plays both exactly as the catalog
 * unit does.
 */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';
import {
  serializeCustomAerospaceState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import type { ICampaignBattle } from '../campaignBattle';

import { simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { restartWithLibrary } from './soloCustomFixture';
import { findSoloBattle, inSoloDatabase } from './soloFixture';
import {
  damagedButDeployable,
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

type Family = 'vehicles' | 'aerospace';

const settings = {
  ...operationSettings,
  radius: 4,
  turnLimit: 3,
};

/** The aircraft meets guns that reach its altitude. */
const opponentRef: Record<Family, string> = {
  vehicles: 'locust-lct-1v',
  aerospace: 'marauder-mad-3r',
};

function catalogUnit(ref: string) {
  const unit = getNodeCanonicalUnitService().getByIdSync(ref, { strict: true });
  if (!unit) throw new Error(`Missing catalog unit ${ref}`);
  return UnitContract.parse(unit);
}

/** Save the editor's copy of a catalog vehicle or fighter to the library. */
function saveCopy(family: Family, ref: string): string {
  const source = catalogUnit(ref);
  const identity = {
    id: 'custom-copy',
    chassis: String(source.chassis),
    variant: String(source.model),
    era: Era.DARK_AGE,
  };
  let data;
  if (family === 'vehicles')
    data = serializeCustomVehicleState(mapToVehicleState(source), identity);
  else {
    if (!isDefinitionForFamily('aerospace', source))
      throw new Error('Wrong fixture family');
    data = serializeCustomAerospaceState(
      mapAerospaceDefinitionToState(source),
      identity,
    );
  }
  const created = getUnitRepository().create({
    chassis: identity.chassis,
    variant: identity.variant,
    data,
  });
  if (!created.success || !created.data) throw new Error('Library save failed');
  return formatUnitReference(created.data.id, family);
}

/** Two settled missions with `alpha` as the catalog unit or its saved copy. */
async function playTwoMissions(
  family: Family,
  catalogRef: string,
  source: 'canonical' | 'custom',
  rngSeed: number,
) {
  restartWithLibrary();
  const unitRef =
    source === 'custom' ? saveCopy(family, catalogRef) : catalogRef;
  const { tonnage } = catalogUnit(catalogRef);
  const company = twoUnitCompany();
  const [alpha, bravo] = company.selectedUnits;
  const access = freshAccess();
  enrollSeededCompany(
    access,
    'snapshot',
    soloEnrollmentSchema.parse({
      ...company,
      selectedUnits: [
        {
          ...alpha,
          unitRef,
          unitSource: source,
          ...(source === 'custom' && { sourceVersion: 1 }),
          name: 'Alpha',
          tonnage,
        },
        bravo,
      ],
    }),
    { currentDate: '2026-01-01T00:00:00.000Z', rngSeed },
  );
  const body = () => readSoloSource(soloDatabase(), access).record.body;
  const mission = async (commandId: string) => {
    const desk: ISoloOperationDesk = soloOperationDesk(access);
    const opening = await launchSoloOperation(
      access,
      prepareSoloOperation(access, {
        ...settings,
        opponentRef: opponentRef[family],
        commandId,
        rosterUnitIds: ['alpha'],
        expected: desk.head,
        offerId: desk.offers[0].id,
        forceId: desk.forces[0].id,
      }),
    );
    const { id, events } = opening.session;
    restartWithLibrary();
    const final = simulateSoloBattle(access, id, events.length);
    restartWithLibrary();
    applySoloBattle(access, id);
    return { opening, final };
  };
  const first = await mission('first');
  const carried = body().unitCombatStates.alpha;
  const limits = body().unitMaxStates!.alpha;
  const second =
    carried.combatReady &&
    carried.destroyedLocations.length === 0 &&
    carried.destroyedComponents.length === 0 &&
    damagedButDeployable(first.final)
      ? await mission('second')
      : undefined;
  return {
    unitRef,
    first,
    second,
    carried,
    limits,
    settled: body().unitCombatStates.alpha,
  };
}

const alphaUnit = (battle: ICampaignBattle) =>
  battle.session.units.find((unit) => unit.side === 'player')!;

/** A play with the facts that name the design, and the clock, left out. */
function comparable(play: Awaited<ReturnType<typeof playTwoMissions>>) {
  const { first, second, carried, limits, settled, unitRef } = play;
  const battle = ({ opening, final }: typeof first) => ({
    condition: alphaUnit(opening).campaignCondition,
    events: final.session.events.map((event) => event.type),
    end: final.session.currentState.units[alphaUnit(opening).id],
  });
  return JSON.parse(
    JSON.stringify(
      {
        first: battle(first),
        second: second && battle(second),
        carried,
        settled,
        limits: {
          armor: limits.maxArmorPerLocation,
          structure: limits.maxStructurePerLocation,
          ammo: limits.maxAmmoPerBin,
        },
      },
      (key, value: unknown) =>
        [
          'lastCombatOutcomeId',
          'destroyedAt',
          'lastUpdated',
          'unitRef',
        ].includes(key)
          ? undefined
          : value,
    )
      .split(parseUnitReference(unitRef).id)
      .join('DESIGN')
      .split(parseUnitReference(unitRef).id.replace(/^custom-/, ''))
      .join('DESIGN'),
  ) as unknown;
}

it.each([
  ['vehicles', 'vehicles:manticore-heavy-tank', 14],
  ['aerospace', 'aerospace:stuka-stu-k5', 3],
] as const)(
  'carries the damage of a saved %s unit to its next battle as the catalog unit does',
  async (family, catalogRef, firstSeed) => {
    const catalogPlay = await inSoloDatabase(() =>
      findSoloBattle({
        needs: 'alpha damaged and deployable after the first mission',
        firstSeed,
        play: (seed) =>
          playTwoMissions(family, catalogRef, 'canonical', seed).then(
            (play) => ({ seed, play }),
          ),
        fits: ({ play }) => play.second !== undefined,
      }),
    );
    const saved = await inSoloDatabase(() =>
      playTwoMissions(family, catalogRef, 'custom', catalogPlay.seed),
    );

    const { first, second, carried, limits } = saved;
    expect(second).toBeDefined();
    // Damage is recorded from the first battle and is below the limits.
    const sum = (values: Readonly<Record<string, number>>) =>
      Object.values(values).reduce((total, value) => total + value, 0);
    expect(sum(carried.currentArmorPerLocation)).toBeLessThan(
      sum(limits.maxArmorPerLocation),
    );
    // The next battle opens with it.
    const condition = alphaUnit(second!.opening).campaignCondition!;
    expect(condition.armor).toEqual(carried.currentArmorPerLocation);
    expect(condition.structure).toEqual(carried.currentStructurePerLocation);
    expect(
      second!.opening.session.currentState.units[alphaUnit(second!.opening).id]
        .armor,
    ).toMatchObject(carried.currentArmorPerLocation);
    expect(alphaUnit(first.opening).unitRef).toBe(saved.unitRef);

    expect(comparable(saved)).toEqual(comparable(catalogPlay.play));
  },
  240_000,
);
