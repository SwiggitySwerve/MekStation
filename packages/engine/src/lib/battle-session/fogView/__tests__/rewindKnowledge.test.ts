/** What a side learned after a point, told to the game master who goes back. */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { DEMOLITION_CHARGE_ID } from '@/utils/gameplay/demolitionState';

import { foldKnowledge } from '../rewindKnowledge';
import {
  deviceView,
  fogBattle,
  framesFor,
  severalSidedBattle,
} from './fogBattle.test-helpers';

const { Player: BLUE, Opponent: RED, Third: GREEN } = GameSide;

function learned(side: GameSide, events: readonly IGameEvent[], point: number) {
  const fold = foldKnowledge(side, events, point);
  let step = fold.next();
  while (!step.done) step = fold.next();
  return step.value.learned!;
}

/** Any event of the kind, appended to the record so far. */
const then = (
  events: readonly IGameEvent[],
  type: GameEventType,
  payload: object,
  turn = 1,
  phase = GamePhase.WeaponAttack,
): readonly IGameEvent[] => [
  ...events,
  {
    ...events[1]!,
    id: `event-${events.length}`,
    sequence: events.length,
    type,
    turn,
    phase,
    payload: payload as IGameEvent['payload'],
  },
];

const openingWith = (
  change: (payload: IGameCreatedPayload) => Partial<IGameCreatedPayload>,
  battle = fogBattle(),
): readonly IGameEvent[] =>
  battle.slice(0, 2).map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return { ...event, payload: { ...payload, ...change(payload) } };
  });

const OPENING = openingWith(() => ({}));

describe('units', () => {
  const events = fogBattle();
  const last = events.at(-1)!.sequence;

  it('names every unit a side found after the opening', () => {
    const { units } = learned(BLUE, events, 1);
    const found = deviceView(framesFor(BLUE, events)).state.fogView as {
      readonly contacts: Record<string, { readonly detail: string }>;
    };
    expect(units.length).toBeGreaterThan(0);
    expect(
      Object.fromEntries(units.map(({ unitId, now }) => [unitId, now])),
    ).toEqual(
      Object.fromEntries(
        Object.entries(found.contacts).map(([id, { detail }]) => [id, detail]),
      ),
    );
    expect(units.every(({ then }) => then === null)).toBe(true);
  });

  it('says from which step to which a unit is known better', () => {
    const contact = framesFor(BLUE, events).findIndex(
      (_, index, frames) =>
        Object.keys(
          (
            deviceView(frames.slice(0, index + 1)).state?.fogView as
              | { readonly contacts: object }
              | undefined
          )?.contacts ?? {},
        ).length > 0,
    );
    expect(learned(BLUE, events, contact).units).toContainEqual({
      unitId: expect.stringMatching(/^red-/),
      then: 'contact',
      now: 'exact',
    });
  });

  it('says nothing when nothing came after the point', () => {
    expect(learned(BLUE, events, last)).toEqual({
      side: BLUE,
      units: [],
      secrets: [],
    });
  });

  it('counts what the game master told only for the side that was told', () => {
    const record = then(
      openingWith(() => ({}), severalSidedBattle(3)),
      GameEventType.UnitRevealed,
      { unitId: 'red-1', detail: 'identified', toSide: BLUE },
    );
    expect(learned(BLUE, record, 1).units).toEqual([
      { unitId: 'red-1', then: null, now: 'identified' },
    ]);
    expect(learned(GREEN, record, 1).units).toEqual([]);
  });
});

describe('a sealed order', () => {
  const events = fogBattle();
  // Red's first order that was still sealed when it was given and that Blue
  // read later.
  const told = new Set(
    framesFor(BLUE, events).flatMap((frame) =>
      (frame?.events ?? [])
        .filter(({ type }) => type === GameEventType.AttackDeclared)
        .map(({ timestamp, turn, payload }) =>
          JSON.stringify([
            timestamp,
            turn,
            (payload as { readonly attackerId?: string }).attackerId,
          ]),
        ),
    ),
  );
  const order = events.find(
    ({ type, timestamp, turn, payload }) =>
      type === GameEventType.AttackDeclared &&
      (payload as { readonly attackerId: string }).attackerId.startsWith(
        'red-',
      ) &&
      told.has(
        JSON.stringify([
          timestamp,
          turn,
          (payload as { readonly attackerId: string }).attackerId,
        ]),
      ),
  )!;
  const secret = {
    kind: 'order',
    unitId: (order.payload as { readonly attackerId: string }).attackerId,
    given: { sequence: order.sequence, turn: order.turn, phase: order.phase },
  };

  it('is named when the other side has read it since', () => {
    expect(learned(BLUE, events, order.sequence).secrets).toContainEqual(
      secret,
    );
  });

  it('is gone from the list one point earlier, and never told of the own side', () => {
    expect(
      learned(BLUE, events, order.sequence - 1).secrets,
    ).not.toContainEqual(secret);
    expect(learned(RED, events, order.sequence).secrets).not.toContainEqual(
      secret,
    );
  });
});

describe('a secret order', () => {
  const HEX = { q: 0, r: 7 };

  it('is artillery that came down since', () => {
    const ordered = then(OPENING, GameEventType.HexAttackDeclared, {
      attackerId: 'red-1',
      hex: HEX,
      targetKind: 'artillery',
      range: 12,
      weaponAttacks: [
        { weaponId: 'gun', weaponName: 'Gun', landsTurn: 2 },
      ] as unknown as readonly IWeaponAttackData[],
    });
    const landed = then(
      ordered,
      GameEventType.HexAttackResolved,
      {
        attackerId: 'red-1',
        hex: HEX,
        landed: HEX,
        targetKind: 'artillery',
        weaponId: 'gun',
        weaponName: 'Gun',
        roll: 7,
        toHitNumber: 7,
        hit: true,
        damage: 10,
        heat: 0,
        shotsFired: 0,
        firedTurn: 1,
      },
      2,
      GamePhase.Movement,
    );
    expect(learned(BLUE, landed, 2).secrets).toEqual([
      {
        kind: 'artillery',
        unitId: 'red-1',
        hex: HEX,
        given: { sequence: 2, turn: 1, phase: GamePhase.WeaponAttack },
      },
    ]);
    // Still in the air, or ordered only after the point: nothing given away.
    expect(learned(BLUE, ordered, 2).secrets).toEqual([]);
    expect(learned(BLUE, landed, 1).secrets).toEqual([]);
    expect(learned(RED, landed, 2).secrets).toEqual([]);
  });

  it('is work on charges that went off since', () => {
    const laid = then(OPENING, GameEventType.UnitOrderGiven, {
      unitId: 'red-1',
      order: 'lay-charges',
    });
    const set = then(
      laid,
      GameEventType.UnitOrderGiven,
      { unitId: 'red-1', order: 'set-charges' },
      2,
    );
    const { position } = (
      deviceView(framesFor(RED, OPENING)).state.units as Record<
        string,
        { readonly position: { readonly q: number; readonly r: number } }
      >
    )['red-1']!;
    const blown = then(
      set,
      GameEventType.HexAttackResolved,
      {
        attackerId: 'red-2',
        hex: position,
        targetKind: 'building',
        weaponId: DEMOLITION_CHARGE_ID,
        weaponName: 'Demolition Charge',
        roll: 0,
        toHitNumber: 0,
        hit: true,
        damage: 20,
        heat: 0,
        shotsFired: 0,
      },
      3,
    );
    expect(learned(BLUE, blown, 3).secrets).toEqual([
      {
        kind: 'charges',
        unitId: 'red-1',
        hex: position,
        given: { sequence: 2, turn: 1, phase: GamePhase.WeaponAttack },
      },
    ]);
    expect(learned(BLUE, set, 3).secrets).toEqual([]);
    expect(learned(RED, blown, 3).secrets).toEqual([]);
  });

  it('is the hex a unit arrived in where the side saw it', () => {
    const opening = openingWith(({ units }) => ({
      units: units.map((unit) =>
        unit.id === 'red-2' ? { ...unit, arrivesOnTurn: 2 } : unit,
      ),
    }));
    const chosen = (hex: object) =>
      then(opening, GameEventType.ArrivalHexChosen, { unitId: 'red-2', hex });
    const arrive = (hex: object) =>
      then(chosen(hex), GameEventType.UnitArrived, {
        unitId: 'red-2',
        position: hex,
        facing: 3,
        turn: 2,
      });
    // Beside a blue unit, and behind the ridge.
    expect(learned(BLUE, arrive({ q: 0, r: 4 }), 2)).toMatchObject({
      units: [{ unitId: 'red-2', then: null, now: 'contact' }],
      secrets: [{ kind: 'arrival', unitId: 'red-2', hex: { q: 0, r: 4 } }],
    });
    expect(learned(BLUE, arrive({ q: 0, r: -8 }), 2)).toEqual({
      side: BLUE,
      units: [],
      secrets: [],
    });
  });
});

describe('the exit of a tunnel', () => {
  const SEEN = { q: 0, r: 4 };
  const UNSEEN = { q: 0, r: -8 };
  const went = (events: readonly IGameEvent[], exit: object) =>
    then(
      then(events, GameEventType.UnitWentBelow, {
        unitId: 'red-2',
        tunnelId: 'north',
        entrance: { q: -3, r: -5 },
      }),
      GameEventType.TunnelExitChosen,
      { unitId: 'red-2', exit, due: 2 },
    );
  const came = (events: readonly IGameEvent[], position: object) =>
    then(events, GameEventType.UnitCameUp, {
      unitId: 'red-2',
      position,
      facing: 3,
    });
  const secret = {
    kind: 'arrival',
    unitId: 'red-2',
    hex: SEEN,
    given: { sequence: 3, turn: 1, phase: GamePhase.WeaponAttack },
  };

  it('is named for the side that saw the unit come up since', () => {
    const trip = came(went(OPENING, SEEN), SEEN);
    expect(learned(BLUE, trip, 3).secrets).toEqual([secret]);
    // Before the order there was nothing to know.
    expect(learned(BLUE, trip, 1).secrets).toEqual([]);
    expect(learned(RED, trip, 3).secrets).toEqual([]);
  });

  it('is not named for a side that did not see it', () => {
    const trip = came(went(OPENING, UNSEEN), UNSEEN);
    expect(learned(BLUE, trip, 3).secrets).toEqual([]);
  });

  it('is no secret any more once the unit came up by then', () => {
    const first = came(went(OPENING, SEEN), SEEN);
    const again = came(went(first, SEEN), SEEN);
    expect(learned(BLUE, again, first.length - 1).secrets).toEqual([]);
  });
});

describe('a hidden minefield', () => {
  const HEX = { q: 2, r: 5 };
  const FIELD = {
    type: 'conventional',
    damagePerLeg: 6,
    density: 15,
    hidden: true,
  } as const;
  const mined = openingWith(() => ({ minefields: { '2,5': FIELD } }));

  it('is named for the side that found it since', () => {
    const found = then(mined, GameEventType.MinefieldChanged, {
      operation: 'detect',
      hex: HEX,
      minefield: FIELD,
      detectingSide: BLUE,
      reason: 'detection',
    });
    expect(learned(BLUE, found, 1).secrets).toEqual([
      { kind: 'minefield', hex: HEX },
    ]);
    expect(learned(BLUE, found, 2).secrets).toEqual([]);
    expect(learned(RED, found, 1).secrets).toEqual([]);
  });

  it('is named for everybody once it went off', () => {
    const blown = then(mined, GameEventType.MinefieldChanged, {
      operation: 'detonate',
      hex: HEX,
      minefield: { ...FIELD, revealed: true, detonated: true },
      sourceUnitId: 'blue-1',
      reason: 'movement_detonation',
    });
    for (const side of [BLUE, RED])
      expect(learned(side, blown, 1).secrets).toEqual([
        { kind: 'minefield', hex: HEX },
      ]);
  });

  it('says when it was laid if that was in the battle', () => {
    const laid = then(OPENING, GameEventType.MinefieldChanged, {
      operation: 'add',
      hex: HEX,
      minefield: FIELD,
      reason: 'laid',
    });
    const found = then(laid, GameEventType.MinefieldChanged, {
      operation: 'detect',
      hex: HEX,
      minefield: FIELD,
      detectingSide: BLUE,
      reason: 'detection',
    });
    expect(learned(BLUE, found, 2).secrets).toEqual([
      {
        kind: 'minefield',
        hex: HEX,
        given: { sequence: 2, turn: 1, phase: GamePhase.WeaponAttack },
      },
    ]);
    expect(learned(BLUE, found, 1).secrets).toEqual([]);
  });
});
