/** Glider wings, powered flight and suicide implants of catalog infantry. */
import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { applyRunnerImplantReactions } from '@/simulation/runner/phases/implantReactions';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  createDamageAppliedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import { withInfantryAbilities } from '@/utils/gameplay/movement/runtimeInfantryMP';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';
import { recordEvent } from './recordEvent';

const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';
const RIFLES = 'infantry/clan-foot-point-anti-mech-rifle';
const JUMP_PLATOON = 'infantry/aa-jump-infantry-292nd-league-regulars';
const SQUAD = 'battlearmor/Achileus Light Battle Armor [David](Sqd4)';

const TANK = 'vehicles/Manticore Heavy Tank (C3M)';
const FIGHTER = 'aerospace/Stuka STU-K5';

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
  troopers?: number,
  order: 'detonate' | 'detonate-half' = 'detonate',
): readonly IGameEvent[] {
  const from = battle.session.getSession().events.length;
  battle.session.giveUnitOrder('attacker', order, { troopers });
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
    expect(ordersOf(battle)).toContain('detonate');
    // One order with a number took the place of this one.
    expect(ordersOf(battle)).not.toContain('detonate-half');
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

  it('explode the fuel tank the platoon stands on', () => {
    const { q, r } = units(armed(PLATOON)).attacker.position;
    const features = [
      {
        type: TerrainType.Building,
        level: 1,
        constructionFactor: 5,
        fuelTankElevation: 1,
        fuelTankMagnitude: 20,
      },
    ];
    const battle = catalogBattle(PLATOON, 0, undefined, [], {
      abilities,
      terrain: [{ q, r, features }],
    });
    const men = units(battle).attacker.structure.platoon!;
    const events = detonate(battle);
    expect(
      damageTo(events, 'target').reduce((sum, { damage }) => sum + damage, 0),
    ).toBe(Math.round(men * 0.57) + 20);
    expect(
      events.filter(
        ({ type, actorId }) =>
          type === GameEventType.UnitDestroyed && actorId === 'attacker',
      ),
    ).toHaveLength(1);
    expect(units(battle).attacker.destroyed).toBe(true);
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
  it('of seven troopers do their damage and leave the rest standing', () => {
    const battle = armed(PLATOON);
    const men = units(battle).attacker.structure.platoon!;
    const dealt = damageTo(detonate(battle, 7), 'target');
    expect(dealt.reduce((sum, { damage }) => sum + damage, 0)).toBe(4);
    expect(units(battle).attacker.destroyed).toBe(false);
    expect(units(battle).attacker.structure.platoon).toBe(men - 7);
  });

  it.each([0, -1, 1.5, 99])('of %s troopers cannot be ordered', (troopers) => {
    const battle = armed(PLATOON);
    const men = units(battle).attacker.structure.platoon!;
    detonate(battle, troopers);
    expect(units(battle).attacker.structure.platoon).toBe(men);
  });

  it('of half a platoon still go off in a battle recorded with that order', () => {
    const battle = armed(PLATOON);
    const men = units(battle).attacker.structure.platoon!;
    detonate(battle, undefined, 'detonate-half');
    expect(units(battle).attacker.structure.platoon).toBe(
      men - Math.floor(men / 2),
    );
    expectReloads(battle.session.getSession());
  });

  it('kill the leader with the last trooper, and not before', () => {
    for (const [troopers, killed] of [
      [3, false],
      [4, true],
    ] as const) {
      const battle = armed(SQUAD);
      detonate(battle, troopers);
      const [delta] = deriveUnitCombatDeltas(battle.session.getSession());
      expect(delta.pilotState.killed).toBe(killed);
    }
  });

  // TWGameManager.java:14144-14155: from the highest number down.
  it('of two of a squad take its last troopers', () => {
    const battle = armed(SQUAD);
    detonate(battle, 2);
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
    detonate(battle, 3);
    expectReloads(battle.session.getSession());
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

// TWGameManager.java:14161-14296: the crew's own unit suffers, nobody else.
describe('suicide implants of a crew', () => {
  const MEK = 'battlemechs/2-star-league/standard/Atlas AS7-D';
  const crewed = (source: string): ICatalogBattle => {
    const battle = catalogBattle(source, 1, undefined, [], {
      abilities: { attacker: ['suicide_implants'] },
    });
    // The side that lost the initiative acts first.
    if (battle.session.getActiveUnitId() === 'target')
      battle.session.passActivation('target');
    return battle;
  };

  it.each([
    ["'Mech", MEK, ['head']],
    ['vehicle', TANK, ['Front', 'Left', 'Rear', 'Right', 'Turret']],
  ])('of a %s take a point of structure and its life', (_kind, file, where) => {
    const battle = crewed(file);
    const before = units(battle).attacker;
    // Every die is a 2, so no critical roll takes anything.
    battle.load(Array<number>(60).fill(2));
    const events = detonate(battle);
    const after = units(battle).attacker;
    expect(damageTo(events, 'target')).toEqual([]);
    expect(after.destroyed).toBe(true);
    expect(after.armor).toEqual(before.armor);
    const hurt = Object.keys(before.structure).filter(
      (at) => after.structure[at] !== before.structure[at],
    );
    expect(hurt.sort()).toEqual(where);
    for (const at of hurt)
      expect(after.structure[at]).toBe(before.structure[at] - 1);
    const [delta] = deriveUnitCombatDeltas(battle.session.getSession());
    expect(delta.pilotState).toMatchObject({ killed: true, wounds: 6 });
    expectReloads(battle.session.getSession());
  });

  it('of an aircraft take a point off its nose', () => {
    const battle = crewed(FIGHTER);
    const before = units(battle).attacker.armor.nose;
    detonate(battle);
    const after = units(battle).attacker;
    expect(after.armor.nose).toBe(before - 1);
    expect(after.destroyed).toBe(true);
    expect(after.pilotWounds).toBe(6);
  });

  it("roll twice for a critical hit in the 'Mech's head", () => {
    const battle = crewed(MEK);
    // Twice an 8 for one hit, then two dice for the slot.
    battle.load([4, 4, 1, 1, 4, 4, 1, 2]);
    const hits = detonate(battle).filter(
      ({ type }) => type === GameEventType.CriticalHitResolved,
    );
    expect(hits).toHaveLength(2);
  });

  it('are not ordered by a crew that is unconscious', () => {
    const battle = crewed(MEK);
    recordEvent(battle.session, ({ id, currentState }, sequence) =>
      createPilotHitEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'attacker',
        wounds: 1,
        totalWounds: 1,
        source: 'head_hit',
        consciousnessCheckRequired: true,
        consciousnessCheckPassed: false,
      }),
    );
    expect(ordersOf(battle)).not.toContain('detonate');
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
