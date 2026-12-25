/**
 * CASE and CASE II containment at all four places ammunition explodes:
 * interactive critical hit, interactive heat, runner critical hit, runner heat.
 * Rules: MegaMek 48fcb2f64 TWRulesExplosions.java:75-135 (CASE II) and
 * TWDamageManager.java:969-1176 (ordinary CASE, structure and criticals).
 */
import type { IWeapon } from '@/simulation/ai/types';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runHeatPhase } from '@/simulation/runner/phases';
import { applyHeatInducedAmmoExplosions } from '@/simulation/runner/phases/heatAmmoExplosions';
import { applyCritAmmoExplosions } from '@/simulation/runner/phases/weaponAttackAmmoExplosions';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAmmoExplosionPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { CAPPED_AMMO_EXPLOSIONS } from '../ammoTracking';
import {
  buildCriticalSlotManifest,
  type CriticalHitEvent,
  type CriticalSlotManifest,
} from '../criticalHitResolution';
import { createDamageAppliedEvent } from '../gameEvents';
import { appendEvent, createGameSession, startGame } from '../gameSession';
import {
  appendAmmoBinExplosionEvents,
  appendCritInducedAmmoExplosionEvents,
} from '../gameSessionAttackResolution.ammoExplosions';
import { createD6RollerFromDiceRoller } from '../gameSessionHeat.helpers';
import { createDiceRoll } from '../hitLocation';

const BIN = 'bin-1';

interface IScenario {
  readonly location: string;
  readonly level: 'none' | 'case' | 'case_ii';
  /** The house rule that caps what an explosion does. */
  readonly capped?: boolean;
  /** Structure and protection of the centre torso behind the location. */
  readonly inner?: { readonly structure?: number; readonly level?: 'case' };
  /** One round, so this is the explosion's whole damage. */
  readonly damage: number;
  readonly armor: number;
  readonly rear?: number;
  readonly structure: number;
  /** Armor already shot away before the explosion. */
  readonly currentArmor?: number;
  /** Structure that takes more or less than the damage. */
  readonly structureType?: 'composite' | 'reinforced';
  readonly secondBin?: boolean;
}

const rulesOf = (scenario: IScenario): string[] =>
  scenario.capped ? [CAPPED_AMMO_EXPLOSIONS] : [];

/** Only a critical hit has destroyed the bin's slot before the explosion. */
function sessionFor(scenario: IScenario, slotHit = true): IGameSession {
  const { location } = scenario;
  const rear =
    scenario.rear === undefined ? {} : { [`${location}_rear`]: scenario.rear };
  const bins = [BIN, ...(scenario.secondBin ? ['bin-2'] : [])];
  const session = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: rulesOf(scenario),
    },
    [GameSide.Player, GameSide.Opponent].map((side) => ({
      id: side === GameSide.Player ? 'attacker' : 'target',
      name: side,
      side,
      unitRef: side,
      pilotRef: side,
      gunnery: 4,
      piloting: 5,
      armorByLocation: {
        center_torso: 20,
        [location]: scenario.armor,
        ...rear,
      },
      structureByLocation: {
        center_torso: scenario.inner?.structure ?? 21,
        [location]: scenario.structure,
      },
      ...(scenario.structureType && {
        structureTypeByLocation: { [location]: scenario.structureType },
      }),
      caseProtection: {
        ...(scenario.level === 'none' ? {} : { [location]: scenario.level }),
        ...(scenario.inner?.level
          ? { center_torso: scenario.inner.level }
          : {}),
      },
      ammoConstruction: bins.map((binId) => ({
        binId,
        weaponType: 'AC/20',
        location,
        maxRounds: 1,
        damagePerRound: scenario.damage,
        isExplosive: true,
      })),
      criticalSlotManifest: buildCriticalSlotManifest({
        [location]: [
          ...bins.map((binId, slotIndex) => ({
            slotIndex,
            componentType: 'ammo' as const,
            componentName: 'AC/20 Ammo',
            ammoBinId: binId,
            destroyed: slotHit && binId === BIN,
          })),
          {
            slotIndex: bins.length,
            componentType: 'heat_sink' as const,
            componentName: 'Heat Sink',
            destroyed: false,
          },
        ],
      }),
    })),
  );
  const started = startGame(session, GameSide.Player);
  if (scenario.currentArmor === undefined) return started;
  return appendEvent(
    started,
    createDamageAppliedEvent({
      gameId: started.id,
      sequence: started.events.length,
      turn: started.currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId: 'target',
      location,
      damage: scenario.armor - scenario.currentArmor,
      armorRemaining: scenario.currentArmor,
      structureRemaining: scenario.structure,
      locationDestroyed: false,
    }),
  );
}

/** The runner reads explosion damage from the weapon the bin feeds. */
function weaponsFor(scenario: IScenario): readonly IWeapon[] {
  return [
    {
      id: 'AC/20-0',
      name: 'AC/20',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: scenario.damage,
      heat: 7,
      minRange: 0,
      ammoPerTon: 1,
      destroyed: false,
    },
  ];
}

const manifestsFor = (state: IGameState): Map<string, CriticalSlotManifest> =>
  new Map([['target', state.units.target.criticalSlotManifest!]]);

/** The listed dice, then ones. */
function d6Stream(dice: readonly number[]): () => number {
  let index = 0;
  return () => dice[index++] ?? 1;
}

const binHit = (location: string): CriticalHitEvent => ({
  type: 'critical_hit_resolved',
  payload: {
    unitId: 'target',
    location: location as never,
    componentType: 'ammo',
    componentName: 'AC/20 Ammo',
    slotIndex: 0,
    ammoBinId: BIN,
    effect: 'Ammo destroyed',
    destroyed: true,
  },
});

interface IOutcome {
  readonly manifest: CriticalSlotManifest | undefined;
  readonly unit: IUnitGameState;
  readonly events: readonly IGameEvent[];
}

type Site = (scenario: IScenario, dice: readonly number[]) => IOutcome;

const SITES: ReadonlyArray<readonly [string, Site]> = [
  [
    'interactive critical hit',
    (scenario, dice) => {
      const session = sessionFor(scenario);
      const next = appendCritInducedAmmoExplosionEvents({
        session,
        criticalEvents: [binHit(scenario.location)],
        targetId: 'target',
        d6Roller: d6Stream(dice),
      });
      return {
        unit: next.currentState.units.target,
        manifest: next.currentState.units.target.criticalSlotManifest,
        events: next.events.slice(session.events.length),
      };
    },
  ],
  [
    'interactive heat',
    (scenario, dice) => {
      const session = sessionFor(scenario);
      const d6 = d6Stream(dice);
      const next = appendAmmoBinExplosionEvents({
        session,
        unitId: 'target',
        bin: session.currentState.units.target.ammoState![BIN],
        source: 'HeatInduced',
        phase: GamePhase.Heat,
        d6Roller: createD6RollerFromDiceRoller(() =>
          createDiceRoll(d6(), d6()),
        ),
      });
      return {
        unit: next.currentState.units.target,
        manifest: next.currentState.units.target.criticalSlotManifest,
        events: next.events.slice(session.events.length),
      };
    },
  ],
  [
    'runner critical hit',
    (scenario, dice) => {
      const events: IGameEvent[] = [];
      const state = sessionFor(scenario).currentState;
      const manifests = manifestsFor(state);
      const { currentState } = applyCritAmmoExplosions({
        currentState: state,
        events,
        gameId: state.gameId,
        unitId: 'attacker',
        targetId: 'target',
        damageResult: { criticalEvents: [binHit(scenario.location)] },
        d6Roller: d6Stream(dice),
        weaponsByUnit: new Map([['target', weaponsFor(scenario)]]),
        manifestsByUnit: manifests,
        optionalRules: rulesOf(scenario),
        critUnitDestroyed: false,
        critDestructionCause: undefined,
      });
      return {
        unit: currentState.units.target,
        manifest: manifests.get('target'),
        events,
      };
    },
  ],
  [
    'runner heat',
    (scenario, dice) => {
      const events: IGameEvent[] = [];
      const state = sessionFor(scenario, false).currentState;
      // The bin's own slot takes none of the criticals that follow.
      const manifests = manifestsFor(sessionFor(scenario).currentState);
      const currentState = applyHeatInducedAmmoExplosions({
        currentState: state,
        unit: state.units.target,
        unitId: 'target',
        heat: 30,
        events,
        gameId: state.gameId,
        // Two ones fail the heat 30 ammunition check.
        d6Roller: d6Stream([1, 1, ...dice]),
        unitWeapons: weaponsFor(scenario),
        manifestsByUnit: manifests,
        optionalRules: rulesOf(scenario),
      });
      return {
        unit: currentState.units.target,
        manifest: manifests.get('target'),
        events,
      };
    },
  ],
];

const CRITS_PREVENTED = [4, 4];
const CRITS_ALLOWED = [4, 3];
const ONE_CRITICAL = [4, 4];

const criticals = (outcome: IOutcome) =>
  outcome.events.filter(
    (event) => event.type === GameEventType.CriticalHitResolved,
  );

const damageTo = (outcome: IOutcome) =>
  outcome.events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => {
      const payload = event.payload as IDamageAppliedPayload;
      return [payload.location, payload.damage];
    });

describe.each(SITES)('explosion containment: %s', (_name, explode) => {
  const torso = {
    location: 'right_torso',
    armor: 20,
    rear: 10,
    structure: 12,
  } as const;

  it('CASE II takes the rear armor only up to the damage, then one structure', () => {
    const outcome = explode(
      { ...torso, level: 'case_ii', damage: 5 },
      CRITS_PREVENTED,
    );

    expect(damageTo(outcome)).toEqual([
      ['right_torso_rear', 4],
      ['right_torso', 1],
    ]);
    expect(outcome.unit.armor.right_torso_rear).toBe(6);
    expect(outcome.unit.armor.right_torso).toBe(20);
    expect(outcome.unit.structure.right_torso).toBe(11);
  });

  it('CASE II strips the whole rear armor when the damage is enough', () => {
    const outcome = explode(
      { ...torso, level: 'case_ii', damage: 100 },
      CRITS_PREVENTED,
    );

    expect(outcome.unit.armor.right_torso_rear).toBe(0);
    expect(outcome.unit.armor.right_torso).toBe(20);
    expect(outcome.unit.structure.right_torso).toBe(11);
  });

  it.each([
    ['left_arm', 23, undefined, 11],
    ['left_leg', 24, undefined, 12],
    ['head', 9, undefined, 4],
    ['left_arm', 24, 5, 0],
  ] as const)(
    'CASE II in the %s takes at most half its original armor of %i (current %s)',
    (location, armor, currentArmor, left) => {
      const outcome = explode(
        {
          location,
          level: 'case_ii',
          damage: 100,
          armor,
          currentArmor,
          structure: 6,
        },
        CRITS_PREVENTED,
      );

      expect(outcome.unit.armor[location]).toBe(left);
      expect(outcome.unit.structure[location]).toBe(5);
    },
  );

  it('CASE II prevents criticals on 8 or more', () => {
    const outcome = explode({ ...torso, level: 'case_ii', damage: 100 }, [
      ...CRITS_PREVENTED,
      ...ONE_CRITICAL,
    ]);

    expect(criticals(outcome)).toEqual([]);
  });

  it('CASE II lets the structure damage roll for criticals on 7 or less', () => {
    const outcome = explode({ ...torso, level: 'case_ii', damage: 100 }, [
      ...CRITS_ALLOWED,
      ...ONE_CRITICAL,
    ]);

    expect(criticals(outcome).map((event) => event.payload)).toEqual([
      expect.objectContaining({
        location: 'right_torso',
        componentType: 'heat_sink',
      }),
    ]);
    expect(outcome.manifest?.right_torso[1].destroyed).toBe(true);
  });

  it('a second bin struck by the explosion explodes as well', () => {
    const outcome = explode(
      { ...torso, level: 'case_ii', damage: 5, secondBin: true },
      [...CRITS_ALLOWED, ...ONE_CRITICAL, 1, 1, ...CRITS_PREVENTED],
    );

    expect(
      outcome.events.filter(
        (event) => event.type === GameEventType.AmmoExplosion,
      ),
    ).toHaveLength(2);
    expect(outcome.unit.armor.right_torso_rear).toBe(2);
    expect(outcome.unit.structure.right_torso).toBe(10);
  });

  it('ordinary CASE leaves the armor alone and rolls criticals on the structure', () => {
    const outcome = explode(
      { ...torso, level: 'case', damage: 5 },
      ONE_CRITICAL,
    );

    expect(damageTo(outcome)).toEqual([['right_torso', 5]]);
    expect(outcome.unit.armor.right_torso_rear).toBe(10);
    expect(outcome.unit.structure.right_torso).toBe(7);
    expect(criticals(outcome)).toHaveLength(1);
  });

  it('ordinary CASE keeps the excess out of the next location', () => {
    const outcome = explode({ ...torso, level: 'case', damage: 100 }, []);

    expect(damageTo(outcome)).toEqual([['right_torso', 12]]);
    expect(outcome.unit.destroyedLocations).toContain('right_torso');
    expect(outcome.unit.structure.center_torso).toBe(21);
    expect(outcome.unit.destroyed).toBe(false);
  });

  // TWDamageManager.java:979-1092; the excess of 12 structure goes inward.
  it.each([
    ['composite', 'none', 5, 2, 21, 5],
    ['composite', 'none', 10, 0, 17, 16],
    ['composite', 'case', 10, 0, 21, 12],
    ['composite', 'case_ii', 5, 10, 21, 5],
    ['reinforced', 'none', 10, 7, 21, 10],
    ['reinforced', 'none', 27, 0, 18, 15],
    ['reinforced', 'case', 20, 2, 21, 20],
    ['reinforced', 'case', 27, 0, 21, 12],
    ['reinforced', 'case_ii', 5, 11, 21, 5],
  ] as const)(
    '%s structure with protection %s and %i damage keeps %i of 12, the center torso %i',
    (structureType, level, damage, left, center, phase) => {
      const { unit } = explode(
        { ...torso, structureType, level, damage },
        CRITS_PREVENTED,
      );
      expect(unit.structure.right_torso).toBe(left);
      expect(unit.structure.center_torso).toBe(center);
      expect(unit.damageThisPhase).toBe(phase);
    },
  );
});

/** MegaMek 48fcb2f64a1b CoreRulesExplosions.java:57-111, CoreRulesPilot.java:188. */
describe.each(SITES)('capped explosions: %s', (_name, explode) => {
  const torso = {
    location: 'right_torso',
    armor: 20,
    rear: 15,
    structure: 30,
    capped: true,
    damage: 100,
  } as const;
  const limitOf = (outcome: IOutcome) =>
    outcome.events
      .filter((event) => event.type === GameEventType.AmmoExplosion)
      .map((event) => (event.payload as IAmmoExplosionPayload).reducedTo);

  it('without CASE does 20 to the structure and blows out all rear armor', () => {
    const outcome = explode({ ...torso, level: 'none' }, []);

    expect(damageTo(outcome)).toEqual([
      ['right_torso_rear', 15],
      ['right_torso', 20],
    ]);
    expect(outcome.unit.armor.right_torso).toBe(20);
    expect(outcome.unit.structure.right_torso).toBe(10);
    expect(limitOf(outcome)).toEqual([20]);
  });

  it('with CASE does 10 to the structure and at most 10 to the rear armor', () => {
    const outcome = explode({ ...torso, level: 'case' }, []);

    expect(damageTo(outcome)).toEqual([
      ['right_torso_rear', 10],
      ['right_torso', 10],
    ]);
    expect(outcome.unit.structure.right_torso).toBe(20);
    expect(limitOf(outcome)).toEqual([10]);
  });

  it('leaves a small explosion and the armor alone', () => {
    const outcome = explode({ ...torso, level: 'none', damage: 20 }, []);

    expect(damageTo(outcome)).toEqual([['right_torso', 20]]);
    expect(outcome.unit.armor.right_torso_rear).toBe(15);
  });

  it('carries only the rest of the 20 inward when the location is lost', () => {
    const outcome = explode({ ...torso, level: 'none', structure: 12 }, []);

    expect(outcome.unit.destroyedLocations).toContain('right_torso');
    expect(outcome.unit.structure.center_torso).toBe(13);
    expect(outcome.unit.destroyed).toBe(false);
    expect(
      outcome.events
        .filter((event) => event.type === GameEventType.TransferDamage)
        .map((event) => event.payload),
    ).toEqual([
      expect.objectContaining({
        fromLocation: 'right_torso',
        toLocation: 'center_torso',
        damage: 8,
      }),
    ]);
  });

  it('caps what is carried inward by the CASE of the next location', () => {
    const outcome = explode(
      { ...torso, level: 'none', structure: 5, inner: { level: 'case' } },
      [],
    );

    expect(outcome.unit.structure.center_torso).toBe(11);
  });

  it.each([
    ['composite', 0, 7],
    ['reinforced', 2, 21],
  ] as const)(
    'gives %s structure of 12 the same 20: %i left, the center torso %i',
    (structureType, left, center) => {
      const { unit } = explode(
        { ...torso, level: 'none', structure: 12, structureType },
        [],
      );
      expect(unit.structure.right_torso).toBe(left);
      expect(unit.structure.center_torso).toBe(center);
    },
  );

  it.each([
    [true, 1],
    [false, 2],
  ] as const)('capped %s wounds the pilot %i time(s)', (capped, wounds) => {
    const outcome = explode({ ...torso, level: 'case', capped }, []);

    expect(outcome.unit.pilotWounds).toBe(wounds);
    if (!capped) expect(limitOf(outcome)).toEqual([undefined]);
  });
});

it('the simulator plays its heat phase by the capped explosions of the battle', () => {
  const scenario: IScenario = {
    location: 'right_torso',
    level: 'none',
    damage: 100,
    armor: 20,
    rear: 15,
    structure: 30,
  };
  const { currentState } = sessionFor(scenario, false);
  const events: IGameEvent[] = [];
  const state = runHeatPhase({
    state: {
      ...currentState,
      phase: GamePhase.Heat,
      units: {
        ...currentState.units,
        target: { ...currentState.units.target, heat: 80 },
      },
    },
    events,
    gameId: currentState.gameId,
    random: new SeededRandom(1),
    weaponsByUnit: new Map([['target', weaponsFor(scenario)]]),
    optionalRules: [CAPPED_AMMO_EXPLOSIONS],
  });

  expect(state.units.target.structure.right_torso).toBe(10);
});
