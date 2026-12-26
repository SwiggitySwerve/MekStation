import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';
import type { FogAudience } from '@/types/gameplay/FogView';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { GameEventType, GameSide } from '@/types/gameplay';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  buildVisibilityState,
  canPlayerSeeUnit,
} from '@/utils/gameplay/visibility';

import {
  declarationActorId,
  isMatchWireSealedDeclaration,
} from '../../sealedChoices';
import { KnowledgeTrail } from '../knowledgeTrail';
import {
  AUDIENCES,
  deviceView,
  fogBattle,
  framesFor,
  newFold,
  recordedFold,
  severalSidedBattle,
} from './fogBattle.test-helpers';

const events = fogBattle();
const ALL = ['blue-1', 'blue-2', 'red-1', 'red-2'];

const PASSES_THE_TURN = [
  GameEventType.MovementLocked,
  GameEventType.AttackLocked,
  GameEventType.PhysicalAttackLocked,
];

const isForeign = (audience: FogAudience, id: string): boolean =>
  audience === 'watcher' ||
  id.startsWith('blue') !== (audience === GameSide.Player);

/** Index of the first event after which the audience has the contact. */
function firstContact(audience: FogAudience, id: string): number {
  const index = recordedFold(audience).views.findIndex(
    (view) => view !== null && id in view.roster,
  );
  return index === -1 ? events.length : index;
}

const HIDDEN_PAIRS = AUDIENCES.flatMap((audience) =>
  ALL.filter((id) => isForeign(audience, id)).map(
    (id) => [audience, id] as const,
  ),
);

it('is a battle with contact, fire and a loss', () => {
  const kinds = new Set(events.map(({ type }) => type));
  expect(kinds).toContain(GameEventType.AttackResolved);
  expect(kinds).toContain(GameEventType.UnitDestroyed);
  for (const [audience, id] of HIDDEN_PAIRS) {
    const contact = firstContact(audience, id);
    expect(contact).toBeGreaterThan(5);
    expect(contact).toBeLessThan(events.length);
  }
});

describe.each(AUDIENCES)('the view of %s', (audience) => {
  it('is rebuilt on the device from the frames alone', () => {
    const { frames, views } = recordedFold(audience);
    const wire = JSON.parse(JSON.stringify(frames)) as typeof frames;
    expect(deviceView(wire)).toEqual(views.at(-1));
  });

  it('is the same when the battle is folded again', () => {
    expect(framesFor(audience, events)).toEqual(recordedFold(audience).frames);
  });

  it('numbers its frames without a gap', () => {
    const shown = recordedFold(audience).frames.flatMap(
      (frame) => frame?.events ?? [],
    );
    expect(shown.map(({ sequence }) => sequence)).toEqual(
      shown.map((_, i) => i),
    );
  });
});

describe.each(HIDDEN_PAIRS)('what %s learns of %s', (audience, id) => {
  const contact = firstContact(audience, id);
  const baseline = recordedFold(audience).frames;

  it('is nothing at all before the first contact', () => {
    const text = JSON.stringify(baseline.slice(0, contact));
    expect(text).not.toContain(id);
  });

  it('does not change with the facts of the unit while it is unseen', () => {
    const altered = events.map((event) =>
      event.type === GameEventType.GameCreated
        ? withOtherDesign(event, id)
        : event,
    );
    expect(framesFor(audience, altered).slice(0, contact)).toEqual(
      baseline.slice(0, contact),
    );
  });

  it('sends nothing for what the unit does while it is unseen', () => {
    const deeds = events.slice(0, contact).flatMap((event, index) => {
      const payload = JSON.stringify(event.payload);
      const own = ALL.filter((name) => payload.includes(`"${name}"`));
      return own.length === 1 && own[0] === id ? [{ event, index }] : [];
    });
    expect(deeds.length).toBeGreaterThan(5);
    for (const { event, index } of deeds) {
      const frame = baseline[index];
      if (!frame) continue;
      // A lock passes the turn on. That, and nothing else, may be seen.
      expect(PASSES_THE_TURN).toContain(event.type);
      expect(frame.events).toEqual([]);
      for (const { at } of frame.changes)
        expect(['activeSide', 'activeUnitId']).toContain(at.at(-1));
    }
  });

  it('starts with a contact and grows by one step a phase', () => {
    const { views } = recordedFold(audience);
    let step = -1;
    for (const [index, event] of events.entries()) {
      const found = views[index]?.state.fogView as
        | { contacts: Record<string, { detail: never }> }
        | undefined;
      const detail = found?.contacts[id]?.detail;
      const next = detail === undefined ? -1 : FOG_DETAILS.indexOf(detail);
      if (next === step) continue;
      expect(next).toBe(step + 1);
      if (step >= 0) expect(event.type).toBe(GameEventType.PhaseChanged);
      step = next;
    }
  });
});

/** The same unit with another name, crew and record sheet. */
function withOtherDesign(event: IGameEvent, id: string): IGameEvent {
  const payload = event.payload as { units: readonly { id: string }[] };
  const alter = (value: unknown, key: string): unknown => {
    if (key === 'id' || key === 'side') return value;
    if (typeof value === 'number') return value + 1;
    if (typeof value === 'string') return `other ${value}`;
    if (Array.isArray(value)) return value.map((item) => alter(item, ''));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value).map(([name, held]) => [name, alter(held, name)]),
    );
  };
  return {
    ...event,
    payload: {
      ...payload,
      units: payload.units.map((unit) =>
        unit.id === id ? alter(unit, '') : unit,
      ),
    },
  } as unknown as IGameEvent;
}

describe.each([GameSide.Player, GameSide.Opponent] as const)(
  'orders given in secret, seen by %s',
  (side) => {
    const sealed = events
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => isMatchWireSealedDeclaration(event));
    const theirs = sealed.filter(({ event }) =>
      isForeign(side, declarationActorId(event) ?? ''),
    );

    it('says nothing while an order of the other side is sealed', () => {
      const { frames } = recordedFold(side);
      expect(theirs.length).toBeGreaterThan(4);
      for (const { index } of theirs) expect(frames[index]).toBeNull();
    });

    it('shows an own order at once', () => {
      const { frames } = recordedFold(side);
      const mine = sealed.filter((item) => !theirs.includes(item));
      for (const { index } of mine) expect(frames[index]).not.toBeNull();
    });

    it('ends with the state both sides would fold', () => {
      const last = deviceView(recordedFold(side).frames).state;
      const other = deviceView(
        recordedFold(
          side === GameSide.Player ? GameSide.Opponent : GameSide.Player,
        ).frames,
      ).state;
      for (const key of ['turn', 'phase', 'status', 'result'])
        expect(last[key]).toEqual(other[key]);
    });
  },
);

it.each([
  ['contact', false],
  ['identified', true],
] as const)(
  'a unit shown by the game master as %s tells its design: %s',
  (detail, tells) => {
    const opening = events.slice(0, 2);
    const frames = framesFor(GameSide.Player, [
      ...opening,
      {
        ...opening[1]!,
        type: GameEventType.UnitRevealed,
        payload: { unitId: 'red-1', detail },
      },
    ]);
    const sent = JSON.stringify(frames);
    expect(sent).toContain('"unit_revealed"');
    expect(sent.includes('Design of red-1')).toBe(tells);
    expect(sent.includes('ref-red-1')).toBe(tells);
  },
);

it('a unit in sight that the game master shows in full was not found', () => {
  const record = events.slice(0, firstContact(GameSide.Player, 'red-1') + 1);
  const { gameId, turn, phase } = record.at(-1)!;
  const shown = createUnitRevealedEvent(gameId, record.length, turn, phase, {
    unitId: 'red-1',
    detail: 'exact',
  });
  const rows = (told: readonly IGameEvent[]) =>
    told
      .filter(({ type }) => type === GameEventType.UnitRevealed)
      .map(({ payload }) => payload);
  const [frame] = framesFor(GameSide.Player, [...record, shown]).slice(-1);
  expect(rows(frame?.events ?? [])).toEqual([shown.payload]);
  const again = new KnowledgeTrail().withFinds(
    [shown],
    [...record, shown],
    GameSide.Player,
  );
  expect(rows(again)).toEqual([shown.payload]);
});

describe('a battle of three sides', () => {
  const three = severalSidedBattle(3);
  const { units } = three[0]!.payload as IGameCreatedPayload;
  const sides = [GameSide.Player, GameSide.Opponent, GameSide.Third] as const;
  /** After each event: the units the side has a contact of. */
  const met = new Map(
    sides.map((side) => {
      const fold = newFold(side);
      return [
        side,
        three.map((event) => {
          fold.next(event);
          return new Set(Object.keys(fold.current()?.roster ?? {}));
        }),
      ] as const;
    }),
  );
  /** Whether a side has had the unit in sight, by the rules of the battle. */
  const found = new Map(
    sides.map((side) => {
      const seen = new Set<string>();
      const events: IGameEvent[] = [];
      return [
        side,
        three.map((event) => {
          events.push(event);
          const state = deriveState('battle', events);
          const sight = buildVisibilityState(state, {
            grid: createMinimalGrid(12),
          });
          for (const unit of Object.values(state.units))
            if (
              unit.side === side ||
              (!unit.hasRetreated && canPlayerSeeUnit(side, unit.id, sight))
            )
              seen.add(unit.id);
          return new Set(seen);
        }),
      ] as const;
    }),
  );
  const LAST = three.length - 1;

  it('hides the sides from each other at first, and not for all at once', () => {
    for (const side of sides) expect(met.get(side)![5]!.size).toBe(2);
    const partly = three.some((_, at) =>
      units.some(
        ({ id, side }) =>
          new Set(
            sides
              .filter((each) => each !== side)
              .map((each) => met.get(each)![at]!.has(id)),
          ).size === 2,
      ),
    );
    expect(partly).toBe(true);
    expect(met.get(GameSide.Player)![LAST]!.size).toBeGreaterThan(2);
  });

  it.each([...sides, 'watcher'] as const)(
    'names no unit to %s that they may not know',
    (audience) => {
      const frames = framesFor(audience, three);
      const may = (at: number, id: string, owner: GameSide) =>
        audience === 'watcher'
          ? sides
              .filter((side) => side !== owner)
              .every((side) => found.get(side)![at]!.has(id))
          : found.get(audience)![at]!.has(id);
      frames.slice(0, LAST).forEach((frame, at) => {
        const sent = JSON.stringify(frame);
        for (const { id, side } of units)
          if (!may(at, id, side)) expect(sent).not.toContain(id);
      });
      expect(JSON.stringify(frames)).toContain('green-1');
    },
  );
});
