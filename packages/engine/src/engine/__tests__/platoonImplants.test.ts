/** Glider wings, powered flight and suicide implants of catalog infantry. */
import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import { applyRunnerImplantReactions } from '@/simulation/runner/phases/implantReactions';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { deriveState } from '@/utils/gameplay/gameState';
import { withInfantryAbilities } from '@/utils/gameplay/movement/runtimeInfantryMP';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';
const RIFLES = 'infantry/clan-foot-point-anti-mech-rifle';
const JUMP_PLATOON = 'infantry/aa-jump-infantry-292nd-league-regulars';
const SQUAD = 'battlearmor/Achileus Light Battle Armor [David](Sqd4)';

const units = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units;
const damageTo = (events: readonly IGameEvent[], unitId: string) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter((payload) => payload.unitId === unitId);

function ordersOf(battle: ICatalogBattle): readonly string[] {
  return availableUnitOrders(battle.session.getSession(), 'attacker');
}

/** Order the detonation in the attacker's turn and resolve the weapon phase. */
function detonate(
  battle: ICatalogBattle,
  order: 'detonate' | 'detonate-half' = 'detonate',
): readonly IGameEvent[] {
  const from = battle.session.getSession().events.length;
  battle.session.giveUnitOrder('attacker', order);
  battle.session.advancePhase();
  return battle.session.getSession().events.slice(from);
}

describe('suicide implants', () => {
  const abilities = { attacker: ['suicide_implants'] };
  const armed = (source: string): ICatalogBattle =>
    catalogBattle(source, 0, undefined, [], { abilities });

  it('are ordered only by a unit that has them, in the weapon phase', () => {
    expect(ordersOf(catalogBattle(PLATOON, 0))).not.toContain('detonate');
    const battle = armed(PLATOON);
    expect(ordersOf(battle)).toEqual(
      expect.arrayContaining(['detonate', 'detonate-half']),
    );
    battle.session.advancePhase();
    expect(ordersOf(battle)).not.toContain('detonate');
  });

  // SuicideImplantsAttackAction.java:65,99-101: 0.57 a trooper.
  it('go off with the weapon fire and damage what shares the hex', () => {
    const battle = armed(PLATOON);
    const men = units(battle).attacker.structure.platoon!;
    const before = battle.session.getSession().events.length;
    battle.session.giveUnitOrder('attacker', 'detonate');
    expect(units(battle).attacker.destroyed).toBe(false);
    battle.session.advancePhase();
    const events = battle.session.getSession().events.slice(before);
    const dealt = damageTo(events, 'target').reduce(
      (sum, { damage }) => sum + damage,
      0,
    );
    expect(dealt).toBe(Math.round(men * 0.57));
    expect(units(battle).attacker.destroyed).toBe(true);
    expect(units(battle).attacker.structure.platoon).toBe(0);
  });

  it('do no damage at a distance', () => {
    const battle = catalogBattle(PLATOON, 1, undefined, [], { abilities });
    expect(damageTo(detonate(battle), 'target')).toEqual([]);
    expect(units(battle).attacker.destroyed).toBe(true);
  });

  // TWGameManager.java resolveBattleArmorSuicide: the squad alone.
  it('of a squad destroy the squad alone', () => {
    const battle = armed(SQUAD);
    expect(damageTo(detonate(battle), 'target')).toEqual([]);
    expect(units(battle).attacker.destroyed).toBe(true);
    expect(Object.values(units(battle).attacker.structure)).toEqual([
      0, 0, 0, 0,
    ]);
  });

  // SuicideImplantsAttackAction.java:59-60, TWGameManager.java:14105-14121:
  // the player says how many go.
  it('of half a platoon do half the damage and leave the rest standing', () => {
    const battle = armed(PLATOON);
    const men = units(battle).attacker.structure.platoon!;
    const half = Math.floor(men / 2);
    const dealt = damageTo(detonate(battle, 'detonate-half'), 'target');
    expect(dealt.reduce((sum, { damage }) => sum + damage, 0)).toBe(
      Math.round(half * 0.57),
    );
    expect(units(battle).attacker.destroyed).toBe(false);
    expect(units(battle).attacker.structure.platoon).toBe(men - half);
  });

  // TWGameManager.java:14144-14155: from the highest number down.
  it('of half a squad take its last troopers', () => {
    const battle = armed(SQUAD);
    detonate(battle, 'detonate-half');
    expect(units(battle).attacker.destroyed).toBe(false);
    const { structure } = units(battle).attacker;
    expect(
      Object.keys(structure)
        .sort()
        .map((location) => structure[location]! > 0),
    ).toEqual([true, true, false, false]);
  });

  it('leave a battle that reads back from its saved log', () => {
    const battle = armed(SQUAD);
    detonate(battle, 'detonate-half');
    const { id, events, currentState } = battle.session.getSession();
    const stored = events.map(
      (event) =>
        JSON.parse(
          JSON.stringify(prepareEventForSerialization(event)),
        ) as IGameEvent,
    );
    expect(deriveState(id, stored)).toEqual(currentState);
    for (const event of stored) {
      expect(() =>
        acceptAttributedReplayEvent(
          bindLegacyJsonImage('match-log-idb', 2, event),
          'match-log-idb',
        ),
      ).not.toThrow();
    }
  });

  // TWDamageManager.java:2739-2825: each hit's dead take enemies with them.
  it('take enemies in the hex with every trooper a hit kills', () => {
    // An Atlas ten hexes off shoots the platoon standing with another Atlas.
    const shot = (implants: boolean) => {
      const battle = catalogBattle(PLATOON, 0, undefined, [], {
        foe: 'battlemechs/2-star-league/standard/Atlas AS7-D',
        abilities: { attacker: implants ? ['suicide_implants'] : [] },
      });
      const from = battle.session.getSession().events.length;
      // Its long-range missiles: a roll of 12, then threes.
      const missiles = battle.target.weapons.filter(({ id }) =>
        id.includes('lrm'),
      );
      battle.session.applyAttack(
        'foe',
        'attacker',
        missiles.map(({ id }) => id),
      );
      battle.load([6, 3, 6, 3]);
      battle.session.advancePhase();
      const events = battle.session.getSession().events.slice(from);
      return {
        dead: damageTo(events, 'attacker').map(({ damage }) => damage),
        back: damageTo(events, 'target').map(({ damage }) => damage),
      };
    };
    const plain = shot(false);
    expect(plain.dead.length).toBeGreaterThan(0);
    expect(plain.back).toEqual([]);
    expect(shot(true).back).toEqual(
      plain.dead
        .map((dead) => Math.round(dead * 0.57))
        .filter((damage) => damage > 0),
    );
  });
});

// The simulator resolves the same rule against its own log.
it('sets the same blast off in the simulator', () => {
  const battle = catalogBattle(PLATOON, 0, undefined, [], {
    abilities: { attacker: ['suicide_implants'] },
  });
  const { id, currentState } = battle.session.getSession();
  const events = [...battle.session.getSession().events];
  const from = events.length;
  events.push(
    createDamageAppliedEvent({
      gameId: id,
      sequence: from,
      turn: currentState.turn,
      unitId: 'attacker',
      sourceUnitId: 'target',
      location: 'platoon',
      damage: 10,
      armorRemaining: 0,
      structureRemaining: 1,
      locationDestroyed: false,
    }),
  );
  applyRunnerImplantReactions(
    currentState,
    { events, gameId: id },
    from,
    () => 3,
  );
  // Ten dead: 6 damage to the enemy in the hex.
  expect(
    damageTo(events.slice(from), 'target').map(({ damage }) => damage),
  ).toEqual([6]);
});

describe('prosthetic wings', () => {
  /**
   * Whether the platoon reaches `steps` hexes ahead, over ground that is
   * `level` high where it starts or where it goes.
   */
  function moves(
    platoon: string,
    abilities: readonly string[],
    options: {
      readonly steps: number;
      readonly from?: number;
      readonly to?: number;
      readonly type?: MovementType;
    },
  ): boolean {
    const { steps, from = 0, to = 0 } = options;
    const setting = { abilities: { attacker: abilities } };
    // Ten hexes apart is where they deploy, so neither walks in the set-up.
    const { q, r } = units(catalogBattle(platoon, 10, undefined, [], setting))
      .attacker.position;
    const goal = { q, r: r - steps };
    const battle = catalogBattle(platoon, 10, undefined, [], {
      ...setting,
      hills: [
        // Its neighbours too: nobody starts on a rock with no way down.
        ...(from
          ? [-1, 0, 1].map((dq) => ({ q: q + dq, r, level: from }))
          : []),
        ...(to ? [{ ...goal, level: to }] : []),
      ],
    });
    let phases = 0;
    while (
      battle.session.getSession().currentState.phase !== GamePhase.Movement
    ) {
      if (phases++ > 10) throw new Error('No movement phase');
      battle.session.advancePhase();
    }
    battle.session.applyMovement(
      'attacker',
      goal,
      Facing.North,
      options.type ?? MovementType.Walk,
    );
    const at = units(battle).attacker.position;
    return at.q === goal.q && at.r === goal.r;
  }

  // ConvInfantry.java:2943-2948.
  it('of a glider drop any number of levels, but climb none', () => {
    const drop = { steps: 1, from: 3 };
    expect(moves(PLATOON, [], drop)).toBe(false);
    expect(moves(PLATOON, ['pl_glider'], drop)).toBe(true);
    expect(moves(PLATOON, ['pl_glider'], { steps: 1, to: 3 })).toBe(false);
  });

  // ConvInfantry.java:1117-1119,1744-1758: VTOL movement on 2 MP.
  it('of powered flight fly on 2 MP, 1 with support weapons', () => {
    const climb = { steps: 1, to: 3 };
    const flies = ['pl_flight'];
    expect(moves(RIFLES, [], climb)).toBe(false);
    expect(moves(RIFLES, flies, climb)).toBe(true);
    expect(moves(RIFLES, flies, { steps: 2 })).toBe(true);
    expect(moves(RIFLES, flies, { steps: 3 })).toBe(false);
    expect(moves(PLATOON, flies, { steps: 2 })).toBe(false);
    expect(moves(PLATOON, [...flies, 'tsm_implant'], { steps: 2 })).toBe(true);
  });

  // ConvInfantry.java:2921-2937. No platoon starts a battle in such air now,
  // but one saved earlier may be in it.
  it.each(['trace', 'vacuum'] as const)(
    'do nothing in %s air',
    (atmosphere) => {
      const { session } = catalogBattle(PLATOON, 10);
      const capability = session.getMovementCapability('attacker')!;
      for (const wings of ['pl_glider', 'pl_flight']) {
        const unit = { abilities: [wings] };
        const here = { ...capability, atmosphere };
        expect(withInfantryAbilities(unit, here)).toBe(here);
        expect(withInfantryAbilities(unit, capability)).not.toBe(capability);
      }
    },
  );

  // MoveStep.java refuses a jump in VTOL movement.
  it('of powered flight take the place of jump jets', () => {
    const jump = { steps: 2, type: MovementType.Jump };
    expect(moves(JUMP_PLATOON, [], jump)).toBe(true);
    expect(moves(JUMP_PLATOON, ['pl_flight'], jump)).toBe(false);
  });
});
