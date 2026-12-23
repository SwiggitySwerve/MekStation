/**
 * CASE and CASE II containment at all four places ammunition explodes:
 * interactive critical hit, interactive heat, runner critical hit, runner heat.
 * Rules: MegaMek 48fcb2f64 TWRulesExplosions.java:75-135 (CASE II) and
 * TWDamageManager.java:969-1176 (ordinary CASE, structure and criticals).
 */
import type { IWeapon } from '@/simulation/ai/types';

import { applyHeatInducedAmmoExplosions } from '@/simulation/runner/phases/heatAmmoExplosions';
import { applyCritAmmoExplosions } from '@/simulation/runner/phases/weaponAttackAmmoExplosions';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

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
  readonly level: 'case' | 'case_ii';
  /** One round, so this is the explosion's whole damage. */
  readonly damage: number;
  readonly armor: number;
  readonly rear?: number;
  readonly structure: number;
  /** Armor already shot away before the explosion. */
  readonly currentArmor?: number;
  readonly secondBin?: boolean;
}

function sessionFor(scenario: IScenario): IGameSession {
  const { location } = scenario;
  const rear =
    scenario.rear === undefined ? {} : { [`${location}_rear`]: scenario.rear };
  const bins = [BIN, ...(scenario.secondBin ? ['bin-2'] : [])];
  const session = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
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
      structureByLocation: { center_torso: 21, [location]: scenario.structure },
      caseProtection: { [location]: scenario.level },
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
            destroyed: binId === BIN,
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
      const state = sessionFor(scenario).currentState;
      const manifests = manifestsFor(state);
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
});
