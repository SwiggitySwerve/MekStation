import type { IFogEventAudience } from '@/lib/battle-session/fogView/stateView';
/**
 * The optional rule "Ghost Targets" (MegaMek `tacops_ghost_target`, standard
 * mode, TO:AR pp.100-102) in turn-by-turn battles between catalog units,
 * against MegaMek 48fcb2f64: Entity.java:6747-6765 and 14725-14790,
 * GhostTargetHelper.java and ComputeTargetToHitMods.java:170-203.
 */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IGameUnit,
  IWeaponStatus,
  UnitOrder,
} from '@/types/gameplay';
import type { IGhostTargetRolledPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { shownEvent } from '@/lib/battle-session/fogView/shownEvents';
import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import {
  electronicWarfareFromUnits,
  hasWorkingECM,
} from '@/utils/gameplay/electronicWarfare';
import { ghostTargetModifiers } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { applyGhostTargetRolled } from '@/utils/gameplay/ghostTargetState';
import { calculateSideInitiativeModifier } from '@/utils/gameplay/initiativeModifiers';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  adapted,
  pilot,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';
import { ATLAS, plain } from './catalogQuirks.test-helpers';

const GUARDIAN = plain('Griffin GRF-2N');
const ANGEL = plain('Nightstar NSR-9J (Holt)');
const CONSOLE = plain('Atlas AS7-D-DC');
const BEAGLE = plain('Black Knight BL-6-KNT');
/** An Angel suite under stealth armor. */
const STEALTH = plain('Tian-Zong TNZ-N1');
/** Seven tons of communications equipment or more, no weapon turn lost. */
const HQ = readCatalogUnit('vehicles/Daimyo HQ 67-K');
const COMMAND_TANK = readCatalogUnit('vehicles/Fury Command Tank CX-17');

const RULE = 'ghost_targets';

interface ISetting {
  readonly rules?: readonly string[];
  readonly friend?: CatalogUnitFile;
  readonly target?: CatalogUnitFile;
}

/** A player's battle, one unit after the other, every die loaded or a 3. */
function battle(
  attacker: CatalogUnitFile,
  { rules = [RULE], friend, target = ATLAS }: ISetting = {},
) {
  const queue: number[] = [];
  let drawn = 0;
  const own = [
    adapted(attacker, GameSide.Player, 'attacker'),
    ...(friend ? [adapted(friend, GameSide.Player, 'friend')] : []),
  ];
  const foes = [adapted(target, GameSide.Opponent, 'target')];
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    own,
    foes,
    [
      ...own.map(({ id }) => pilot(id, GameSide.Player)),
      pilot('target', GameSide.Opponent),
    ] as IGameUnit[],
    {},
    () => {
      drawn += 1;
      return queue.shift() ?? 3;
    },
    [...rules],
    ['elimination'],
    7,
    undefined,
    undefined,
    { sequencedTurns: true },
  );
  const state = () => session.getSession().currentState;
  const events = <T>(type: GameEventType): T[] =>
    session
      .getSession()
      .events.filter((event) => event.type === type)
      .map((event) => event.payload as T);

  /** Every unit takes its activation, then the phase ends. */
  const finishPhase = (act: (id: string) => void = () => {}): void => {
    if (state().phase === GamePhase.Initiative) {
      queue.length = 0;
      queue.push(6, 6, 1, 1);
      session.advancePhase();
      session.advancePhase(GameSide.Player);
      return;
    }
    for (
      let id = session.getActiveUnitId(), turns = 0;
      id;
      id = session.getActiveUnitId()
    ) {
      expect(turns++).toBeLessThan(12);
      act(id);
      if (session.getActiveUnitId() === id) session.passActivation(id);
    }
    session.advancePhase();
  };
  const reach = (phase: GamePhase, act?: (id: string) => void): void => {
    let phases = 0;
    do {
      expect(phases++).toBeLessThan(10);
      finishPhase(act);
    } while (state().phase !== phase);
  };

  /** Side by side, four hexes from the enemy, in the weapon phase after. */
  const closeIn = (given: Partial<Record<string, UnitOrder>> = {}): void => {
    if (state().phase !== GamePhase.Movement) reach(GamePhase.Movement);
    finishPhase((id) => {
      const order = given[id];
      if (order) session.giveUnitOrder(id, order);
      const { position } = state().units[id];
      const home = id === 'target' ? Facing.South : Facing.North;
      session.applyMovement(
        id,
        { q: position.q, r: id === 'target' ? -2 : 2 },
        home,
        MovementType.Walk,
      );
    });
    if (state().phase !== GamePhase.WeaponAttack) reach(GamePhase.WeaponAttack);
  };
  const labels = (id: string) =>
    equipmentOrders(session.getSession(), id).map(({ label }) => label);
  const name = (id: string, label: string): void => {
    const order = equipmentOrders(session.getSession(), id).find(
      (offered) => offered.label === label,
    );
    if (!order) throw new Error(`${id} has no order ${label}: ${labels(id)}`);
    session.switchEquipment(id, order.on, order.weaponId);
  };
  return {
    session,
    state,
    events,
    finishPhase,
    reach,
    closeIn,
    labels,
    name,
    load: (...dice: number[]) => {
      queue.length = 0;
      queue.push(...dice);
      drawn = 0;
    },
    dice: () => drawn,
    rolls: () =>
      events<IGhostTargetRolledPayload>(GameEventType.GhostTargetRolled),
  };
}

type Battle = ReturnType<typeof battle>;

/** The weapon phase of the turn after the suite was switched. */
function set(
  maker: CatalogUnitFile,
  mode: UnitOrder,
  setting?: ISetting,
): Battle {
  const played = battle(maker, setting);
  played.closeIn({ attacker: mode });
  played.reach(GamePhase.WeaponAttack);
  return played;
}

/** The ghost target lines and number of a shot, forecast and declared alike. */
function shot(played: Battle, from: string, at: string) {
  const { session, state } = played;
  while (session.getActiveUnitId() !== from)
    session.passActivation(session.getActiveUnitId()!);
  const weapon = [...session['weaponsByUnit'].get(from)!].find(({ name }) =>
    /medium (pulse )?laser|ppc|gauss/i.test(name),
  )!;
  const { units } = state();
  const grid = session.getGrid();
  const toAI = (id: string) =>
    toAIUnitState(units[id], session['weaponsByUnit'].get(id) ?? [], 4);
  const { config, events, units: rosterUnits } = session.getSession();
  const computer = estimateAIAttackToHit(
    withAttackSight(toAI(from), [toAI(at)], grid, {
      currentState: state(),
      events,
      rosterUnits,
      optionalRules: config.optionalRules,
    }),
    toAI(at),
    { weapon, grid },
  ).finalToHit;
  const { forecasts } = projectComposerAssignments(
    {
      attackerId: from,
      focusedTargetId: at,
      composedTwist: null,
      assignments: [{ weaponId: weapon.id, targetId: at }],
    } as unknown as IAttackIntentState,
    {
      active: true,
      attackerId: from,
      unit: units[from],
      weapons: [
        {
          ...weapon,
          ranges: {
            short: weapon.shortRange,
            medium: weapon.mediumRange,
            long: weapon.longRange,
          },
        } as unknown as IWeaponStatus,
      ],
      session: session.getSession(),
      grid,
    } as never,
  );
  session.applyAttack(from, at, [weapon.id]);
  const declared = played
    .events<IAttackDeclaredPayload>(GameEventType.AttackDeclared)
    .at(-1)!;
  expect([computer, forecasts.get(weapon.id)?.finalToHit]).toEqual([
    declared.toHitNumber,
    declared.toHitNumber,
  ]);
  return declared.modifiers
    .filter((modifier) => modifier.name.startsWith('Ghost Targets'))
    .map((modifier) => [modifier.name, modifier.value]);
}

const PROTECTED = 'Ghost Targets (Target Protected)';
const JAMMED = 'Ghost Targets (Shooter Jammed)';

describe('the ECM modes', () => {
  const orders = (played: Battle) => {
    played.reach(GamePhase.Movement);
    return availableUnitOrders(played.session.getSession(), 'attacker').filter(
      (order) => /ghost/.test(order),
    );
  };

  it('are offered by the rule alone, as the suite allows', () => {
    expect(orders(battle(GUARDIAN))).toEqual(['ghost-targets']);
    expect(orders(battle(ANGEL))).toEqual(['ecm-ghost', 'eccm-ghost']);
    expect(orders(battle(GUARDIAN, { rules: [] }))).toEqual([]);
  });

  it('leave a plain suite without a field and an Angel with a standard one', () => {
    const fields = (played: Battle) =>
      electronicWarfareFromUnits(played.state().units).ecmSuites.map(
        ({ type, mode }) => [type, mode],
      );
    const plainSuite = set(GUARDIAN, 'ghost-targets');
    expect(fields(plainSuite)).toEqual([]);
    expect(hasWorkingECM(plainSuite.state().units.attacker)).toBe(false);

    expect(fields(set(ANGEL, 'ecm-ghost'))).toEqual([['guardian', 'ecm']]);
    expect(fields(set(ANGEL, 'eccm-ghost'))).toEqual([['guardian', 'eccm']]);
  });

  it('take effect on the next turn', () => {
    const played = battle(GUARDIAN);
    played.closeIn({ attacker: 'ghost-targets' });
    expect(played.labels('attacker')).not.toContain('Protect Itself');
  });
});

describe('before anyone fires', () => {
  it('asks each maker for a target or none, and refuses fire until then', () => {
    const played = set(GUARDIAN, 'ghost-targets', { friend: ATLAS });
    const { session } = played;
    expect(session.getActiveUnitId()).toBe('attacker');
    expect(played.labels('attacker')).toEqual([
      'Protect Itself',
      'Protect friend',
      'Jam target',
      'No Ghost Target',
    ]);
    expect(availableUnitOrders(session.getSession(), 'attacker')).toEqual([]);
    const [weapon] = session['weaponsByUnit'].get('attacker')!;
    expect(() =>
      session.applyAttack('attacker', 'target', [weapon.id]),
    ).toThrow('Name a ghost target, or pass, before anyone fires');

    played.load(5, 4);
    played.name('attacker', 'Protect Itself');
    expect(played.rolls()).toEqual([
      {
        unitId: 'attacker',
        gear: 'ecm',
        targetId: 'attacker',
        protects: true,
        targetNumber: 8,
        roll: 9,
        result: 'success',
      },
    ]);
    expect(session.getActiveUnitId()).toBe('attacker');
    expect(played.labels('attacker')).not.toContain('Protect Itself');
  });

  it('a pass does without one, throws no dice, and keeps the shot', () => {
    const played = set(GUARDIAN, 'ghost-targets');
    played.load();
    played.session.passActivation('attacker');
    expect(played.dice()).toBe(0);
    expect(played.rolls()).toEqual([]);
    expect(played.session.getActiveUnitId()).toBe('attacker');
    expect(shot(played, 'attacker', 'target')).toEqual([]);
  });

  it('rolls for all of them once the last maker has chosen', () => {
    const played = battle(CONSOLE, { target: CONSOLE });
    played.closeIn();
    played.load(6, 6, 6, 5);
    played.name('attacker', 'Protect Itself');
    expect(played.rolls()).toEqual([]);
    expect(played.session.getActiveUnitId()).toBe('target');
    played.name('target', 'Protect Itself');
    expect(played.rolls().map(({ unitId, roll }) => [unitId, roll])).toEqual([
      ['attacker', 12],
      ['target', 11],
    ]);
  });

  it('never opens without the rule, nor for a unit that makes none', () => {
    const off = battle(CONSOLE, { rules: [] });
    off.closeIn();
    expect(off.labels('attacker')).not.toContain('Protect Itself');
    const none = battle(GUARDIAN);
    none.closeIn();
    expect(none.labels('attacker')).not.toContain('Protect Itself');
  });

  it('the computer makes none, and then takes its turn', () => {
    const played = battle(ATLAS, { target: CONSOLE });
    played.closeIn();
    const { session } = played;
    expect(session.getActiveUnitId()).toBe('target');
    session.runAITurn(GameSide.Opponent);
    expect(played.rolls()).toEqual([]);
    expect(played.state().units.target.ghostTargetOrders).toEqual({
      console: null,
    });
    expect(session.getActiveUnitId()).toBe('attacker');
  });
});

describe('a ghost target', () => {
  const console = (label: RegExp, dice: number[], setting?: ISetting) => {
    const played = battle(CONSOLE, setting);
    played.closeIn();
    played.load(...dice);
    const order = played.labels('attacker').find((l) => label.test(l))!;
    played.name('attacker', order);
    while (played.session.getActiveUnitId() === 'target')
      played.session.passActivation('target');
    return played;
  };

  it('protects a friend: +1 on every shot at it', () => {
    const played = console(/^Protect Itself/, [4, 4]);
    expect(played.state().units.attacker.ghostTargetCover).toBe(1);
    expect(shot(played, 'target', 'attacker')).toEqual([[PROTECTED, 1]]);
  });

  it("jams an enemy: +1 on its own shots, none on others'", () => {
    const played = console(/^Jam/, [4, 4]);
    expect(played.state().units.target.ghostTargetJamming).toBe(1);
    expect(shot(played, 'attacker', 'target')).toEqual([]);
    expect(shot(played, 'target', 'attacker')).toEqual([[JAMMED, 1]]);
  });

  it('fails below Piloting + 3', () => {
    const played = console(/^Protect Itself/, [4, 3]);
    expect(played.rolls()).toMatchObject([{ roll: 7, result: 'failed' }]);
    expect(played.state().units.attacker.ghostTargetCover).toBeUndefined();
  });

  it('is gone the next turn, when it is asked for again', () => {
    const played = console(/^Protect Itself/, [6, 6]);
    played.reach(GamePhase.WeaponAttack);
    expect(played.state().units.attacker.ghostTargetCover).toBeUndefined();
    expect(played.labels('attacker')).toContain('Protect Itself');
  });

  it('does nothing to a unit with a working probe', () => {
    const jammed = console(/^Jam/, [6, 6], { target: BEAGLE });
    expect(jammed.rolls()).toMatchObject([{ result: 'immune' }]);
    const covered = console(/^Protect Itself/, [6, 6], { target: BEAGLE });
    expect(shot(covered, 'target', 'attacker')).toEqual([]);
  });

  it('is suppressed without a roll by enemy ECM over its maker', () => {
    const played = console(/^Protect Itself/, [6, 6], { target: GUARDIAN });
    expect(played.rolls()).toEqual([
      {
        unitId: 'attacker',
        gear: 'console',
        targetId: 'attacker',
        protects: true,
        result: 'suppressed',
      },
    ]);
    expect(played.dice()).toBe(0);
  });

  it('counts three times at most, and a fourth is lost', () => {
    const played = console(/^Protect Itself/, [3, 3]);
    const { units } = played.state();
    const held = (cover: number) => ({
      ...played.state(),
      units: {
        ...units,
        attacker: { ...units.attacker, ghostTargetCover: cover },
      },
    });
    const success = {
      unitId: 'attacker',
      gear: 'console',
      targetId: 'attacker',
      protects: true,
      result: 'success' as const,
    };
    const cover = (state: ReturnType<typeof held>) =>
      applyGhostTargetRolled(state, success).units.attacker.ghostTargetCover;
    expect([cover(held(1)), cover(held(2)), cover(held(3))]).toEqual([2, 3, 3]);
  });

  it('from an Angel suite under its own stealth armor jams the maker too', () => {
    const played = set(STEALTH, 'ecm-ghost');
    played.load(6, 6);
    played.name('attacker', 'Jam target');
    expect(played.rolls()).toMatchObject([
      { result: 'success', jamsItself: true },
    ]);
    expect(played.state().units.attacker.ghostTargetJamming).toBe(1);
    expect(shot(played, 'attacker', 'target')).toEqual([[JAMMED, 1]]);
  });

  it('spares TAG, and semi-guided missiles at a tagged unit its cover', () => {
    const effect = { cover: 2, jamming: 1 };
    const lines = (isTag: boolean, followsTag: boolean) =>
      ghostTargetModifiers(effect, { isTag, followsTag }).map(
        ({ value }) => value,
      );
    expect(lines(false, false)).toEqual([2, 1]);
    expect(lines(false, true)).toEqual([1]);
    expect(lines(true, false)).toEqual([]);
  });

  it('replays from the log to the same battle', () => {
    const played = console(/^Jam/, [6, 6]);
    const { id, events } = played.session.getSession();
    const again = hydrateGameSessionFromEvents(id, events);
    expect(again.currentState.units).toEqual(played.state().units);
  });
});

describe('communications gear and a vehicle command console', () => {
  it.each([
    ['Communications', HQ],
    ['Command Console', COMMAND_TANK],
  ])('%s switch over for the next turn', (gear, vehicle) => {
    const played = battle(vehicle);
    played.reach(GamePhase.Movement);
    played.name('attacker', `${gear}: Ghost Targets On`);
    played.reach(GamePhase.WeaponAttack);
    expect(played.labels('attacker')).not.toContain('Protect Itself');
    played.reach(GamePhase.WeaponAttack);
    expect(played.labels('attacker')).toEqual([
      'Protect Itself',
      'No Ghost Target',
    ]);
    played.name('attacker', 'No Ghost Target');
    expect(played.labels('attacker')).toContain(`${gear}: Ghost Targets Off`);
  });

  it('communications then give no initiative bonus', () => {
    const played = battle(HQ);
    const bonus = () =>
      calculateSideInitiativeModifier(played.state(), GameSide.Player);
    played.reach(GamePhase.Movement);
    expect(bonus()).toBe(2);
    played.name('attacker', 'Communications: Ghost Targets On');
    expect(bonus()).toBe(2);
    played.reach(GamePhase.Movement);
    expect(bonus()).toBe(0);
  });
});

describe('under fog of war', () => {
  it('an enemy is not told of the order, and only of what it meets', () => {
    const played = battle(CONSOLE);
    played.closeIn();
    played.load(6, 6);
    played.name('attacker', 'Protect Itself');
    const { events } = played.session.getSession();
    const order = events.find(
      ({ type, payload }) =>
        type === GameEventType.EquipmentSwitched &&
        (payload as { weaponId?: string }).weaponId?.startsWith('ghost:'),
    )!;
    const roll = events.find(
      ({ type }) => type === GameEventType.GhostTargetRolled,
    )!;
    const audience: IFogEventAudience = {
      audience: GameSide.Opponent,
      sides: [GameSide.Player, GameSide.Opponent],
      seesHex: () => true,
      owns: (id) => id === 'target',
      sees: () => true,
      saw: () => true,
      detail: () => 'contact',
    };
    expect(shownEvent(order, audience)).toBeNull();
    expect(order.visibility).toBe('actor-only');
    expect(shownEvent(roll, audience)?.payload).toEqual({
      unitId: 'attacker',
      targetId: 'attacker',
      protects: true,
      result: 'success',
    });
    expect(
      shownEvent(roll, { ...audience, sees: () => false, saw: () => false }),
    ).toBeNull();
  });
});
