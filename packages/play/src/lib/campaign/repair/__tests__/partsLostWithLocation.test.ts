/**
 * What a destroyed location takes with it: on the repair list, in the parts a
 * repair asks for, and in the next battle. Catalog units throughout.
 */
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  createInitialCombatState,
  type IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import { resolveCriticalHits } from '@/utils/gameplay/criticalHitResolution';

import hunchback from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json';
import madCat from '../../../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Mad Cat Prime.json';
import catapult from '../../../../../../../public/data/units/battlemechs/3-succession-wars/experimental/Catapult CPLT-C3.json';
import daedalus from '../../../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Daedalus DAD-4A.json';
import manticore from '../../../../../../../public/data/units/vehicles/Manticore Heavy Tank.json';
import { battleCondition } from '../../battle/battleCondition';
import { breakParts } from '../../maintenance/maintenanceDamage';
import { unitMaxStateFromAdapted } from '../../maxState/unitMaxStateResolver';
import { applyUnitDelta } from '../../processors/postBattleProcessor.helpers';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { applyCompletedRepair } from '../repairTicketLifecycle';

const NOW = '3025-01-05T00:00:00.000Z';

function designOf(data: unknown) {
  const design = adaptUnitFromData(data as never);
  return { design, limits: unitMaxStateFromAdapted('unit-1', design) };
}

const whole = (limits: IUnitMaxState): IUnitCombatState =>
  createInitialCombatState({
    unitId: limits.unitId,
    armorPerLocation: limits.maxArmorPerLocation,
    structurePerLocation: limits.maxStructurePerLocation,
    ammoPerBin: limits.maxAmmoPerBin,
  });

/** The record after a battle that began as `before` and cost `places`. */
function battle(
  limits: IUnitMaxState,
  places: readonly string[],
  criticalHits: readonly CarriedCriticalHit[] = [],
  before = whole(limits),
  matchId = 'match-1',
): IUnitCombatState {
  const delta: IUnitCombatDelta = {
    unitId: limits.unitId,
    side: GameSide.Player,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: before.currentArmorPerLocation,
    internalsRemaining: {
      ...before.currentStructurePerLocation,
      ...Object.fromEntries(places.map((place) => [place, 0])),
    },
    destroyedLocations: [...before.destroyedLocations, ...places],
    destroyedComponents: [],
    criticalHits,
    heatEnd: 0,
    ammoRemaining: before.ammoRemaining,
    openingCondition: {
      pilotWounds: 0,
      heat: 0,
      armor: before.currentArmorPerLocation,
      structure: before.currentStructurePerLocation,
      ammo: before.ammoRemaining,
      ...(before.destroyedLocations.length > 0 && {
        destroyedLocations: before.destroyedLocations as [string, ...string[]],
      }),
    },
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
  };
  return applyUnitDelta(before, delta, matchId, NOW, false, undefined, limits);
}

const partsAsked = (
  state: IUnitCombatState,
  limits: IUnitMaxState,
): readonly string[] =>
  buildTicketsFromUnitState({
    state,
    maxState: limits,
    matchId: 'match-1',
    createdAt: NOW,
  })
    .filter(({ kind }) => kind === 'component')
    .map(({ location, componentName }) => `${location}: ${componentName}`);

const ARM = ['Upper Arm Actuator', 'Lower Arm Actuator', 'Hand Actuator'];

it('asks for the weapons and actuators of a side torso and the arm it takes', () => {
  const { limits } = designOf(hunchback);
  const state = battle(limits, ['right_torso', 'right_arm']);
  expect(partsAsked(state, limits)).toEqual([
    'right_torso: Autocannon/20',
    ...ARM.map((name) => `right_arm: ${name}`),
    'right_arm: Medium Laser',
  ]);
});

it('empties the bins of a lost location and leaves the others', () => {
  const { limits } = designOf(hunchback);
  const bins = Object.keys(limits.maxAmmoPerBin);
  expect(bins).toHaveLength(2);
  const empty = battle(limits, ['left_torso', 'left_arm']);
  expect(Object.values(empty.ammoRemaining)).toEqual([0, 0]);
  const full = battle(limits, ['right_torso', 'right_arm']);
  expect(full.ammoRemaining).toEqual(limits.maxAmmoPerBin);
});

it('lists a weapon that was hit before its arm went only once', () => {
  const { limits } = designOf(hunchback);
  const laser = limits.mountedParts!.find(
    ({ location, weaponId }) => location === 'left_arm' && weaponId,
  )!;
  const { slotCount: _, ...slot } = laser;
  const state = battle(
    limits,
    ['left_arm'],
    [{ ...slot, effect: 'weapon_destroyed', destroyed: true }],
  );
  expect(partsAsked(state, limits)).toEqual([
    'left_arm: Medium Laser',
    ...ARM.map((name) => `left_arm: ${name}`),
  ]);
});

it('does not ask again for a location lost before this battle', () => {
  const { limits } = designOf(hunchback);
  const old: IUnitCombatState = {
    ...whole(limits),
    currentStructurePerLocation: {
      ...limits.maxStructurePerLocation,
      left_arm: 0,
    },
    destroyedLocations: ['left_arm'],
  };
  const state = battle(limits, ['right_arm'], [], old, 'match-2');
  expect(partsAsked(state, limits)).toEqual([
    ...ARM.map((name) => `right_arm: ${name}`),
    'right_arm: Medium Laser',
  ]);
});

it('takes jump jets, heat sinks and engine slots, but no structure', () => {
  const { limits } = designOf(daedalus);
  const engineHit: CarriedCriticalHit = {
    location: 'center_torso',
    slotIndex: 0,
    componentType: 'engine',
    componentName: 'Fusion Engine',
    effect: 'engine_hit',
    destroyed: true,
  };
  const state = battle(limits, ['right_torso', 'right_arm'], [engineHit]);
  // One engine, however many of its slots are gone.
  expect(partsAsked(state, limits)).toEqual([
    'center_torso: Fusion Engine',
    'right_torso: ISDoubleHeatSink',
    'right_torso: Jump Jet',
    'right_torso: Jump Jet',
    'right_torso: Jump Jet',
    'right_torso: ISStreakSRM4',
    'right_arm: Upper Arm Actuator',
    'right_arm: Lower Arm Actuator',
    'right_arm: ISDoubleHeatSink',
    'right_arm: ISERMediumLaser',
  ]);
  expect(state.destroyedComponents[0].hits).toHaveLength(4);
  expect(whyUnitStaysHome(state, limits)).toMatch(/engine/);
});

it('asks for the same when the arm is blown off, which hits its every slot', () => {
  const { design, limits } = designOf(daedalus);
  const dice = [6, 6];
  const { events, locationBlownOff } = resolveCriticalHits(
    'unit-1',
    'right_arm',
    design.criticalSlotManifest!,
    buildDefaultComponentDamageState(),
    () => dice.shift() ?? 1,
  );
  expect(locationBlownOff).toBe(true);
  const hits = events.flatMap(({ type, payload }) =>
    type === 'critical_hit_resolved' ? [payload as CarriedCriticalHit] : [],
  );
  expect(hits.length).toBeGreaterThan(8);
  const asked = (criticalHits: readonly CarriedCriticalHit[]) =>
    [...partsAsked(battle(limits, ['right_arm'], criticalHits), limits)].sort();
  expect(asked(hits)).toEqual(asked([]));
  expect(asked([])).toHaveLength(4);
});

it('leaves an XL engine that lost a side torso one more hit to take', () => {
  const { limits } = designOf(madCat);
  const state = battle(limits, ['left_torso', 'left_arm']);
  // The two slots that went with the torso are on record.
  const engine = state.destroyedComponents.find(
    ({ componentType }) => componentType === 'engine',
  );
  expect(engine?.hits).toHaveLength(2);
  const broken = breakParts(limits, state, () => 1, '3025-01-06');
  expect(
    broken?.state.destroyedComponents.find(
      ({ componentType }) => componentType === 'engine',
    )?.hits,
  ).toHaveLength(3);
});

it('asks for one weapon when both locations it is split over are lost', () => {
  const { limits } = designOf(catapult);
  const state = battle(limits, ['right_torso', 'right_arm']);
  expect(
    partsAsked(state, limits).filter((part) => /Arrow/.test(part)),
  ).toHaveLength(1);
});

it.each(['right_torso', 'right_arm'])(
  'takes a weapon split over two locations when only the %s is lost',
  (place) => {
    const { limits } = designOf(catapult);
    // As a save gives the limits back; it names one location alone.
    const saved = JSON.parse(JSON.stringify(limits)) as IUnitMaxState;
    const launcher = saved.mountedParts!.filter(({ componentName }) =>
      /Arrow/.test(componentName),
    );
    expect(launcher.map(({ location }) => location)).toEqual(['right_torso']);
    expect(
      partsAsked(battle(saved, [place]), saved).filter((part) =>
        /Arrow/.test(part),
      ),
    ).toHaveLength(1);
    expect(
      partsAsked(battle(saved, ['left_arm']), saved).filter((part) =>
        /Arrow/.test(part),
      ),
    ).toHaveLength(0);
  },
);

it('keeps two versions of one design apart, whichever was read last', () => {
  const { design } = designOf(hunchback);
  const { right_torso: torso = [], right_arm: arm = [] } =
    design.criticalSlotManifest!;
  // The same autocannon with two of its slots in the arm.
  const moved = torso
    .filter(({ componentName }) => componentName === 'Autocannon/20')
    .slice(-2);
  const other = {
    ...design,
    criticalSlotManifest: {
      ...design.criticalSlotManifest!,
      right_torso: torso.filter((slot) => !moved.includes(slot)),
      right_arm: [
        ...arm,
        ...moved.map((slot, index) => ({ ...slot, slotIndex: 10 + index })),
      ],
    },
  };
  const read = (version: 'a' | 'b') =>
    unitMaxStateFromAdapted('unit-1', version === 'a' ? design : other, {
      assignedCopy: {
        unitRef: 'own-hunchback',
        unitSource: 'custom',
        digest: version.repeat(64),
      },
    });
  const lostWithArm = (limits: IUnitMaxState) =>
    partsAsked(battle(limits, ['right_arm']), limits).some((part) =>
      /Autocannon/.test(part),
    );
  expect(moved).toHaveLength(2);
  const [first, second] = [read('a'), read('b')];
  expect(second.mountedParts).toEqual(first.mountedParts);
  expect([lostWithArm(first), lostWithArm(second)]).toEqual([false, true]);
  read('a');
  expect([lostWithArm(first), lostWithArm(second)]).toEqual([false, true]);
});

it('takes the guns of a lost turret and no others', () => {
  const { design, limits } = designOf(manticore);
  const state = battle(limits, ['Turret']);
  const inTurret = limits.mountedParts!.filter(
    ({ location }) => location === 'Turret',
  );
  expect(inTurret.length).toBeGreaterThan(0);
  expect(partsAsked(state, limits)).toEqual(
    inTurret.map(({ componentName }) => `Turret: ${componentName}`),
  );
  expect(design.weapons.length).toBeGreaterThan(inTurret.length);
});

it('leaves a rebuilt arm without its laser until the laser is replaced', () => {
  const { design, limits } = designOf(hunchback);
  const lost = battle(limits, ['left_arm']);
  const tickets = buildTicketsFromUnitState({
    state: lost,
    maxState: limits,
    matchId: 'match-1',
    createdAt: NOW,
  });
  const repaired = (kinds: readonly string[]) =>
    tickets
      .filter(({ kind }) => kinds.includes(kind))
      .reduce(
        (state, ticket) => applyCompletedRepair(state, ticket, limits, NOW),
        lost,
      );
  const hits = (state: IUnitCombatState) =>
    battleCondition(design, {
      name: 'Hunchback',
      state,
      pilotWounds: 0,
    }).criticalHits?.map(({ componentName }) => componentName);
  expect(hits(repaired(['structure', 'armor']))).toEqual([
    ...ARM,
    'Medium Laser',
  ]);
  expect(hits(repaired(['structure', 'armor', 'component']))).toBeUndefined();
});
