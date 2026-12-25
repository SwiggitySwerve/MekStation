import type { IRunnerHydratedUnitData } from '@/simulation/runner/SimulationRunner.nativeUnits';
/**
 * Searchlights in dark battles between catalog units, against MegaMek
 * 48fcb2f64: TWGameManager.java:1598-1618, AbstractAttackAction.java:165-190,
 * SearchlightAttackAction.java:80-168, MoveStep.java:3330-3365 and
 * TWDamageManager.java:912-945.
 */
import type {
  IAttackDeclaredPayload,
  IGameCreatedPayload,
  IGameEvent,
  LightCondition,
} from '@/types/gameplay';
import type {
  IEquipmentSwitchedPayload,
  ISearchlightCheckedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { poorVisibilityMovementCost } from '@/utils/gameplay/movement/movementStepCost';
import { QUIRK_CATALOG } from '@/utils/gameplay/quirkModifiers/catalog';
import { carriesSearchlight } from '@/utils/gameplay/searchlights';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import {
  adapted,
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { ATLAS, payloads, plain, reach } from './catalogQuirks.test-helpers';

const night = (
  light: LightCondition,
  setting: ICatalogBattleSetting = {},
): ICatalogBattleSetting => ({
  ...setting,
  conditions: createEnvironmentalConditions({ light }),
});

// Fast enough to close the range on the darkest night.
const HAWK = plain('Shadow Hawk SHD-2H');

/** Six hexes apart, in a weapon phase of a turn in which neither has moved. */
function battleAt(light: LightCondition, setting: ICatalogBattleSetting = {}) {
  const battle = catalogBattle(HAWK, 6, HAWK, [], night(light, setting));
  battle.nextWeaponPhase();
  return battle;
}

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;
const unit = (battle: ICatalogBattle, id: string) => state(battle).units[id];
const events = ({ session }: ICatalogBattle) => session.getSession().events;
const opening = (battle: ICatalogBattle) =>
  events(battle)[0].payload as IGameCreatedPayload;

const orders = (battle: ICatalogBattle, id: string) =>
  equipmentOrders(battle.session.getSession(), id).filter((order) =>
    /light/i.test(order.label),
  );

/** Passes activations until the unit has it. */
function activate(battle: ICatalogBattle, id: string): void {
  for (let passes = 0; passes < 8; passes++) {
    const active = getActivePhaseUnitId(battle.session.getSession());
    if (active === id) return;
    if (!active) break;
    battle.session.passActivation(active);
  }
  throw new Error(`${id} never had the activation`);
}

function give(battle: ICatalogBattle, id: string, label: RegExp): void {
  activate(battle, id);
  const order = orders(battle, id).find((o) => label.test(o.label));
  if (!order) throw new Error(`No order ${String(label)}`);
  battle.session.switchEquipment(id, order.on, order.weaponId);
}

/** The next weapon phase, with the target's light switched off on the way. */
function darkTarget(battle: ICatalogBattle): void {
  reach(battle, GamePhase.Movement);
  give(battle, 'target', /^Searchlight Off$/);
  reach(battle, GamePhase.WeaponAttack);
}

/** The declared number of the attacker's first laser; the forecast agrees. */
function laser(battle: ICatalogBattle): number {
  const weapon = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  activate(battle, 'attacker');
  const { session } = battle;
  const units = state(battle).units;
  const predicted = projectCommittedAttack({
    input: {
      session: session.getSession(),
      grid: session.getGrid(),
      attackerId: 'attacker',
      targetId: 'target',
    },
    weaponAttacks: buildWeaponAttacks(
      [weapon.id],
      battle.attacker.weapons,
      'attacker',
      undefined,
      { attackerUnit: units.attacker },
    ),
    targetHex: units.target.position,
  })?.weaponRangeOptions[0]?.toHitNumber;
  session.applyAttack('attacker', 'target', [weapon.id]);
  const declared = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1)!;
  const number =
    declared.weaponAttacks?.[0]?.toHitNumber ?? declared.toHitNumber;
  expect(predicted).toBe(number);
  return number;
}

describe('the opening of a dark battle', () => {
  it.each<LightCondition>(['dusk', 'full_moon', 'moonless', 'pitch_black'])(
    'records searchlights at %s and starts every light on',
    (light) => {
      const battle = battleAt(light);
      expect(opening(battle).searchlights).toBe(true);
      expect(unit(battle, 'attacker').searchlight).toBe('on');
      expect(unit(battle, 'target').searchlight).toBe('on');
    },
  );

  it.each<LightCondition>(['daylight', 'glare', 'solar_flare'])(
    'records nothing at %s',
    (light) => {
      const battle = battleAt(light);
      expect(opening(battle)).not.toHaveProperty('searchlights');
      expect(unit(battle, 'attacker')).not.toHaveProperty('searchlight');
    },
  );

  // A battle saved before searchlights has no marker.
  it('without the marker lights nothing and offers no order', () => {
    const battle = battleAt('moonless');
    const [first, ...rest] = events(battle);
    const { searchlights: _, ...old } = first.payload as IGameCreatedPayload;
    const log: readonly IGameEvent[] = [{ ...first, payload: old }, ...rest];
    const derived = deriveState(first.gameId, log);
    expect(derived.units.attacker).not.toHaveProperty('searchlight');
    expect(derived.units.target).not.toHaveProperty('searchlight');
  });

  it('knows who carries a light', () => {
    const lights = (attacker: string, target: string | typeof ATLAS) => {
      const battle = catalogBattle(attacker, 6, target, [], night('moonless'));
      return [
        unit(battle, 'attacker').searchlight,
        unit(battle, 'target').searchlight,
      ];
    };
    // The suit mounts one, the Elemental has none, a vehicle always has one.
    expect(
      lights(
        'battlearmor/Constable Pacification Suit [Sensor] (Sqd5)',
        'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
      ),
    ).toEqual(['on', undefined]);
    expect(lights('vehicles/Fensalir Combat WiGE', ATLAS)).toEqual([
      'on',
      'on',
    ]);
    // The quirk gives any unit one.
    expect(
      carriesSearchlight({ unitType: UnitType.BATTLE_ARMOR, unitQuirks: [] }),
    ).toBe(false);
    expect(
      carriesSearchlight({
        unitType: UnitType.BATTLE_ARMOR,
        unitQuirks: ['searchlight'],
      }),
    ).toBe(true);
  });
});

describe('a lit target', () => {
  let clear: number;
  beforeAll(() => {
    clear = laser(battleAt('daylight'));
  });

  // Dusk keeps its +1; pitch black keeps 1 of 4.
  it.each<[LightCondition, number, number]>([
    ['dusk', 1, 1],
    ['full_moon', 0, 2],
    ['moonless', 0, 3],
    ['pitch_black', 1, 4],
  ])('at %s adds %i lit and %i unlit', (light, lit, unlit) => {
    expect(laser(battleAt(light))).toBe(clear + lit);
    const battle = battleAt(light);
    darkTarget(battle);
    expect(unit(battle, 'target').searchlight).toBe('off');
    expect(laser(battle)).toBe(clear + unlit);
  });
});

describe('a searchlight order', () => {
  it('switches the light in movement only', () => {
    const battle = battleAt('moonless');
    reach(battle, GamePhase.Movement);
    give(battle, 'attacker', /^Searchlight Off$/);
    expect(unit(battle, 'attacker').searchlight).toBe('off');
    expect(orders(battle, 'attacker').map((o) => o.label)).toEqual([
      'Searchlight On',
    ]);
    give(battle, 'attacker', /^Searchlight On$/);
    expect(unit(battle, 'attacker').searchlight).toBe('on');
  });

  it('lights a dark enemy for one phase', () => {
    const clear = laser(battleAt('daylight'));
    const battle = battleAt('moonless');
    darkTarget(battle);
    give(battle, 'attacker', /^Light Up target$/);
    expect(unit(battle, 'target').isIlluminated).toBe(true);
    // Once a phase, and nothing to gain on a lit target.
    expect(orders(battle, 'attacker')).toEqual([]);
    expect(laser(battle)).toBe(clear);
    reach(battle, GamePhase.PhysicalAttack);
    expect(unit(battle, 'target').isIlluminated).toBeUndefined();
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker').map((o) => o.label)).toEqual([
      'Light Up target',
    ]);
  });

  it('lights every unit on the way it can see', () => {
    // The friend deploys one hex beside the attacker and walks nowhere.
    const battle = battleAt('moonless', {
      friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    });
    darkTarget(battle);
    give(battle, 'attacker', /^Light Up/);
    const lit = payloads<{ litUnitIds?: string[] }>(
      battle,
      GameEventType.EquipmentSwitched,
    ).at(-1)!.litUnitIds;
    expect(lit).toContain('target');
    expect(lit).not.toContain('attacker');
  });

  it.each<LightCondition>(['dusk'])('is not offered at %s', (light) => {
    const battle = battleAt(light);
    darkTarget(battle);
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual([]);
  });

  it('is not offered on a lit enemy or with its own light off', () => {
    const lit = battleAt('moonless');
    activate(lit, 'attacker');
    expect(orders(lit, 'attacker')).toEqual([]);

    const own = battleAt('moonless');
    reach(own, GamePhase.Movement);
    give(own, 'target', /^Searchlight Off$/);
    give(own, 'attacker', /^Searchlight Off$/);
    reach(own, GamePhase.WeaponAttack);
    activate(own, 'attacker');
    expect(orders(own, 'attacker')).toEqual([]);
  });

  it('reaches no enemy behind the torso', () => {
    const battle = battleAt('moonless');
    reach(battle, GamePhase.Movement);
    give(battle, 'target', /^Searchlight Off$/);
    activate(battle, 'attacker');
    battle.session.applyMovement(
      'attacker',
      unit(battle, 'attacker').position,
      Facing.South,
      MovementType.Walk,
    );
    reach(battle, GamePhase.WeaponAttack);
    activate(battle, 'attacker');
    expect(orders(battle, 'attacker')).toEqual([]);
  });

  it('round-trips through saved JSON', () => {
    const battle = battleAt('moonless');
    darkTarget(battle);
    give(battle, 'attacker', /^Light Up/);
    const saved = JSON.parse(
      JSON.stringify(events(battle)),
    ) as readonly IGameEvent[];
    const restored = hydrateGameSessionFromEvents(saved[0].gameId, saved);
    expect(restored.currentState.units.target.searchlight).toBe('off');
    expect(restored.currentState.units.target.isIlluminated).toBe(true);
    expect(restored.currentState.units.attacker.searchlight).toBe('on');
  });
});

describe('moving with a light on', () => {
  const extra = (light: LightCondition, searchlightOff: boolean) => {
    const battle = battleAt(light);
    if (searchlightOff) {
      reach(battle, GamePhase.Movement);
      give(battle, 'attacker', /^Searchlight Off$/);
    }
    const { walkMP, runMP, jumpMP } = battle.attacker;
    const capability = resolveRuntimeMovementCapability(
      unit(battle, 'attacker'),
      { walkMP, runMP, jumpMP },
    )!;
    return poorVisibilityMovementCost('walk', {
      ...movementCostContextForCapability(MovementType.Walk, capability, {
        environmentalConditions: createEnvironmentalConditions({ light }),
      }),
    });
  };

  it.each<[LightCondition, number, number]>([
    ['full_moon', 0, 1],
    ['moonless', 0, 2],
    ['pitch_black', 3, 3],
  ])('costs %s %i MP a hex lit and %i dark', (light, lit, dark) => {
    expect(extra(light, false)).toBe(lit);
    expect(extra(light, true)).toBe(dark);
  });
});

describe('a hit on the light', () => {
  /** One medium laser that hits: the 2d6 for the location, then what follows. */
  function hit(
    light: LightCondition,
    location: readonly [number, number],
    check: readonly [number, number],
  ) {
    const battle = battleAt(light);
    const weapon = battle.attacker.weapons.find(({ name }) =>
      /medium laser/i.test(name),
    )!;
    const { events: resolved } = battle.fire(
      [weapon.id],
      [6, 6, ...location, ...check],
    );
    return {
      battle,
      checks: resolved
        .filter(({ type }) => type === GameEventType.SearchlightChecked)
        .map(({ payload }) => payload),
    };
  }

  it('destroys the light on a torso roll of 7 or more, and replays', () => {
    const { battle, checks } = hit('moonless', [3, 4], [3, 4]);
    expect(checks).toEqual([
      {
        unitId: 'target',
        location: 'center_torso',
        roll: 7,
        destroyed: true,
      },
    ]);
    expect(unit(battle, 'target').searchlight).toBe('destroyed');
    reach(battle, GamePhase.Movement);
    activate(battle, 'target');
    expect(orders(battle, 'target')).toEqual([]);
    const saved = JSON.parse(
      JSON.stringify(events(battle)),
    ) as readonly IGameEvent[];
    expect(
      hydrateGameSessionFromEvents(saved[0].gameId, saved).currentState.units
        .target.searchlight,
    ).toBe('destroyed');
  });

  it('keeps the light on a 6', () => {
    const { battle, checks } = hit('moonless', [3, 4], [3, 3]);
    expect(checks).toEqual([
      expect.objectContaining({ roll: 6, destroyed: false }),
    ]);
    expect(unit(battle, 'target').searchlight).toBe('on');
  });

  it('is not rolled for on a leg or by day', () => {
    expect(hit('moonless', [2, 3], [6, 6]).checks).toEqual([]);
    expect(hit('daylight', [3, 4], [6, 6]).checks).toEqual([]);
  });
});

describe('what the player is told', () => {
  it('names the light and who lit the unit', () => {
    const battle = battleAt('moonless');
    expect(unitSystemStatus(unit(battle, 'target'))).toContain(
      'Searchlight: On',
    );
    darkTarget(battle);
    give(battle, 'attacker', /^Light Up/);
    expect(unitSystemStatus(unit(battle, 'target'))).toEqual(
      expect.arrayContaining(['Searchlight: Off', 'Lit by a Searchlight']),
    );
    expect(
      unitSystemStatus(unit(battleAt('daylight'), 'target')).join(),
    ).not.toContain('Searchlight');
  });

  it('gives the searchlight quirk an effect', () => {
    expect(QUIRK_CATALOG.searchlight.pipelines).not.toEqual([]);
  });

  it('does not name lit units the viewer cannot see', () => {
    const battle = battleAt('moonless', {
      friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    });
    darkTarget(battle);
    give(battle, 'attacker', /^Light Up/);
    const given = events(battle)
      .filter(({ type }) => type === GameEventType.EquipmentSwitched)
      .at(-1)!;
    // As if the friend, whom the other side cannot see, stood on the line.
    const event = {
      ...given,
      payload: { ...given.payload, litUnitIds: ['friend', 'target'] },
    } as IGameEvent;
    const shown = filterEventForPlayer(
      event,
      GameSide.Opponent,
      state(battle),
      {
        fogOfWar: true,
        canSeeUnit: (_player, id) => id === 'attacker',
      },
    );
    expect((shown?.payload as { litUnitIds?: string[] }).litUnitIds).toEqual([
      'target',
    ]);
  });
});

describe('the computer', () => {
  it('keeps its light on and lights its target before it fires', () => {
    const battle = battleAt('moonless');
    darkTarget(battle);
    activate(battle, 'attacker');
    battle.session.runAITurn(GameSide.Player);
    const recorded = events(battle);
    const lit = recorded.findIndex(
      ({ type, payload }) =>
        type === GameEventType.EquipmentSwitched &&
        (payload as { weaponId?: string }).weaponId === 'light:target',
    );
    const declared = recorded.findIndex(
      ({ type, actorId }) =>
        type === GameEventType.AttackDeclared && actorId === 'attacker',
    );
    expect(lit).toBeGreaterThan(-1);
    expect(declared).toBeGreaterThan(lit);
    expect(unit(battle, 'attacker').searchlight).toBe('on');
  });
});

describe('the simulator on a moonless night', () => {
  const run = (seed: number) =>
    new SimulationRunner(
      seed,
      undefined,
      undefined,
      undefined,
      undefined,
      new Map(
        [GameSide.Player, GameSide.Opponent].map((side) => [
          `${side}-1`,
          {
            side,
            runnerUnitId: `${side}-1`,
            fullUnit: HAWK as unknown as IRunnerHydratedUnitData['fullUnit'],
            position: { q: 0, r: side === GameSide.Player ? 3 : -3 },
            gunnery: 4,
            piloting: 5,
          },
        ]),
      ),
    ).run({
      seed,
      turnLimit: 40,
      unitCount: { player: 1, opponent: 1 },
      mapRadius: 6,
      environmentalConditions: createEnvironmentalConditions({
        light: 'moonless',
      }),
    }).events;
  const battles = [1, 2, 3, 4, 5, 6].map(run);
  const phaseKey = ({ turn, phase }: IGameEvent) => `${turn}:${phase}`;
  const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map((event) => ({ event, payload: event.payload as T }));
  const lightUps = (events: readonly IGameEvent[]) =>
    of<IEquipmentSwitchedPayload>(
      events,
      GameEventType.EquipmentSwitched,
    ).filter(({ payload }) => payload.weaponId?.startsWith('light:'));

  it('records the marker and rolls for the lights that are hit', () => {
    for (const events of battles)
      expect(events[0].payload).toMatchObject({ searchlights: true });
    const checks = battles.flatMap((events) =>
      of<ISearchlightCheckedPayload>(events, GameEventType.SearchlightChecked),
    );
    expect(checks.length).toBeGreaterThan(0);
    for (const { payload } of checks)
      expect(payload.destroyed).toBe(payload.roll >= 7);
  });

  it('lights up a target whose own light is gone, for that phase only', () => {
    expect(battles.flatMap(lightUps).length).toBeGreaterThan(0);
    for (const events of battles) {
      const dark = new Set<string>();
      for (const event of events) {
        if (event.type === GameEventType.SearchlightChecked) {
          const p = event.payload as ISearchlightCheckedPayload;
          if (p.destroyed) dark.add(p.unitId);
        }
        if (event.type !== GameEventType.AttackDeclared) continue;
        const { targetId, modifiers } = event.payload as IAttackDeclaredPayload;
        if (!dark.has(targetId)) continue;
        const lit = lightUps(events).some(
          (up) =>
            phaseKey(up.event) === phaseKey(event) &&
            up.payload.litUnitIds?.includes(targetId),
        );
        expect(modifiers.some(({ name }) => name === 'Target Lit')).toBe(lit);
      }
    }
  });

  it('replays the lights from the recorded events', () => {
    for (const events of battles) {
      const lights = (log: readonly IGameEvent[]) =>
        Object.values(deriveState('round-trip', log).units).map(
          (unit) => unit.searchlight,
        );
      expect(lights(JSON.parse(JSON.stringify(events)))).toEqual(
        lights(events),
      );
    }
  });
});
