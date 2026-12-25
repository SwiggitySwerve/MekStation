import type {
  IGameCreatedPayload,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { FogDetail, IFogContact } from '@/types/gameplay/FogView';

import { GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { missionStanding } from '@/utils/gameplay/objectives/battleMissionStanding';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';

import { buildFogView } from '../stateView';
import { fogBattle } from './fogBattle.test-helpers';

/** Late enough for damage, heat and orders in the state. */
const events = fogBattle().slice(0, 160);
const opening = events[0].payload as IGameCreatedPayload;
const session = {
  config: { ...opening.config, seed: 7654321 },
  createdAt: events[0].timestamp,
  units: opening.units,
  events,
  currentState: deriveState('battle', events),
};
const red = session.currentState.units['red-1'] as IUnitGameState;

const contact = (detail: FogDetail, seen: boolean): IFogContact => ({
  detail,
  seen,
  turn: 1,
  lastKnown: { position: { q: 0, r: 0 }, facing: 0 },
});

function viewWith(
  unit: IUnitGameState,
  contacts: Readonly<Record<string, IFogContact>>,
  audience: GameSide | 'watcher' = GameSide.Player,
  units = session.units,
): string {
  const { currentState } = session;
  return JSON.stringify(
    buildFogView({
      opening: {
        ...opening,
        quickMeta: { bvTotal: 7654321 },
        encounterMeta: {
          encounterId: 'e',
          encounterName: 'Raid',
          templateType: null,
          playerForceSummary: 'Lance',
          opponentSummary: 'Force of 7654321',
        },
      },
      session: {
        ...session,
        units,
        currentState: {
          ...currentState,
          units: { ...currentState.units, 'red-1': unit },
        },
      },
      audience,
      contacts,
    }),
  );
}

/** What a mark on the map shows of the unit under it. */
const MARK = [
  'id',
  'side',
  'position',
  'facing',
  'unitType',
  'destroyed',
  'hasRetreated',
  'hasEjected',
  'lockState',
  'isAirborne',
  'boardId',
  'unitHeight',
  'lamAirMekAltitude',
];

/** How it moved and stands: also shown of a mark, while it is in sight. */
const STANCE = [
  'movementThisTurn',
  'hexesMovedThisTurn',
  'movedBackwardThisTurn',
  'sprintedThisTurn',
  'skiddedThisTurn',
  'isEvading',
  'evasionBonus',
  'prone',
  'isStuck',
  'hullDown',
  'isBracing',
  'isDodging',
  'shutdown',
  'infernoBurning',
  'isIlluminated',
  'torsoTwist',
  'secondaryFacing',
];

function altered(value: unknown): unknown {
  if (typeof value === 'number') return value + 1;
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'string') return `${value} altered`;
  if (Array.isArray(value)) return [...value, 'altered'];
  return { ...(value as object), altered: 1 };
}

/** Every field the unit has, one at a time, with another value. */
const FIELDS = Object.entries(red).filter(([key]) => !MARK.includes(key));

describe('a field of an enemy unit', () => {
  it('is among many', () => expect(FIELDS.length).toBeGreaterThan(15));

  it.each(FIELDS)('%s changes no byte before it may be known', (key, held) => {
    // Keep the state valid: turn order reads these two of the true battle.
    if (key === 'destroyed' || key === 'lockState') return;
    const other = { ...red, [key]: altered(held) } as IUnitGameState;
    const unseen: readonly Readonly<Record<string, IFogContact>>[] = [
      {},
      { 'red-1': contact('exact', false) },
    ];
    for (const known of unseen)
      expect(viewWith(other, known)).toBe(viewWith(red, known));
    const mark = { 'red-1': contact('contact', true) };
    if (STANCE.includes(key))
      expect(viewWith(other, mark)).not.toBe(viewWith(red, mark));
    else expect(viewWith(other, mark)).toBe(viewWith(red, mark));
  });

  it('shows where and what a mark stands for, and no more', () => {
    const view = JSON.parse(
      viewWith(red, { 'red-1': contact('contact', true) }),
    ) as { roster: Record<string, unknown> };
    expect(view.roster['red-1']).toEqual({
      id: 'red-1',
      side: 'opponent',
      name: 'Unknown Contact',
      unitRef: '',
      pilotRef: '',
      gunnery: 4,
      piloting: 5,
    });
  });

  it('gives armour in quarters until the unit is known exactly', () => {
    const full = 9;
    const armorAt = (detail: FogDetail, points: number): unknown =>
      (
        JSON.parse(
          viewWith(
            {
              ...red,
              armor: { ...red.armor, head: points },
            },
            { 'red-1': contact(detail, true) },
            GameSide.Player,
            // A battle state does not say what the armor started with.
            session.units.map((unit) => ({
              ...unit,
              armorByLocation: { head: full },
            })),
          ),
        ) as { state: { units: Record<string, IUnitGameState> } }
      ).state.units['red-1'].armor.head;
    expect(armorAt('exact', full - 1)).toBe(full - 1);
    expect([1, 2, 3, 4].map((points) => armorAt('identified', points))).toEqual(
      [1, 2, 3, 4].map((points) =>
        Math.round((full * Math.ceil((4 * points) / full)) / 4),
      ),
    );
    expect(armorAt('identified', 0)).toBe(0);
  });

  it('comes without the seed of the dice', () => {
    for (const side of [GameSide.Player, GameSide.Opponent, 'watcher'] as const)
      expect(viewWith(red, {}, side)).not.toMatch(/seed|7654321/);
  });

  it('is whole for its own side', () => {
    const view = JSON.parse(viewWith(red, {}, GameSide.Opponent)) as {
      state: { units: Record<string, unknown> };
    };
    expect(view.state.units['red-1']).toEqual(JSON.parse(JSON.stringify(red)));
  });

  it('names no unit to a watcher that only one side knows', () => {
    expect(viewWith(red, {}, 'watcher')).not.toMatch(/(blue|red)-[12]/);
  });
});

describe('what lies on the map', () => {
  const place = ({ q, r }: IUnitGameState['position']) => `${q},${r}`;
  const mine = session.currentState.units['blue-1'] as IUnitGameState;
  const limbsInHex = { [place(mine.position)]: 1, [place(red.position)]: 1 };
  const demolitionCharges = [GameSide.Player, GameSide.Opponent].map(
    (side) => ({ hex: { q: 1, r: 1 }, side, damage: 10 }),
  );
  const state = (
    audience: GameSide | 'watcher',
    limbs: Readonly<Record<string, number>> = limbsInHex,
  ) =>
    buildFogView({
      opening,
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          limbsInHex: limbs,
          demolitionCharges,
        },
      },
      audience,
      contacts: {},
    }).state;

  it('is a limb only where the side has a unit, and only its own charges', () => {
    expect(place(mine.position)).not.toBe(place(red.position));
    expect(state(GameSide.Player)).toMatchObject({
      limbsInHex: { [place(mine.position)]: 1 },
      demolitionCharges: [demolitionCharges[0]],
    });
    expect(state(GameSide.Player).limbsInHex).not.toHaveProperty(
      place(red.position),
    );
  });

  it('does not tell that a limb lay here until somebody took it', () => {
    const taken = { [place(mine.position)]: 0 };
    expect(state(GameSide.Player, taken)).not.toHaveProperty('limbsInHex');
  });
});

it('leaves a list out that holds only what the other side has', () => {
  const { units } = session.currentState;
  const others = {
    limbsInHex: { [coordToKey(red.position)]: 1 },
    demolitionCharges: [
      { hex: { q: 1, r: 1 }, side: GameSide.Opponent, damage: 10 },
    ],
    reinforcements: { 'red-2': { turn: 3, unit: units['red-2'] } },
    c3Network: {
      networks: [
        { networkId: 'c3i-red', type: 'c3i', members: [{ entityId: 'red-1' }] },
      ],
    },
  };
  const keys = (added: object, audience: GameSide | 'watcher') =>
    Object.keys(
      buildFogView({
        opening,
        session: {
          ...session,
          currentState: { ...session.currentState, ...added } as IGameState,
        },
        audience,
        contacts: {},
      }).state,
    );
  for (const audience of [GameSide.Player, 'watcher'] as const)
    expect(keys(others, audience)).toEqual(keys({}, audience));
  expect(keys(others, GameSide.Opponent)).toEqual(
    expect.arrayContaining(Object.keys(others)),
  );
});

describe('a mission', () => {
  const state = (audience: GameSide | 'watcher') =>
    buildFogView({
      opening,
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          mission: {
            kind: 'breakthrough',
            attacker: 'opponent',
            crippledAtStart: ['red-2'],
            exit: { edge: 'south', percent: 50, unitIds: ['red-1', 'red-2'] },
          },
          victoryPoints: { player: 1, opponent: 2 },
          reinforcements: Object.fromEntries(
            session.units.map((unit) => [
              unit.id,
              { turn: 3, unit: session.currentState.units[unit.id] },
            ]),
          ) as never,
        },
      },
      audience,
      // Known, so that only the mission's own rule can hold them back.
      contacts: {
        'red-1': contact('exact', true),
        'red-2': contact('exact', true),
      },
    }).state as unknown as IGameState;

  it('tells the other side the goal, not the units or their number', () => {
    const shown = state(GameSide.Player);
    expect(shown.mission).toEqual({
      kind: 'breakthrough',
      attacker: 'opponent',
      crippledAtStart: [],
      exit: { edge: 'south', percent: 50, unitIds: [] },
    });
    expect(shown.victoryPoints).toEqual({ player: 1, opponent: 2 });
    expect(missionGoal(shown, shown.mission!, 'player').detail).toContain(
      '50% of their units',
    );
    expect(missionStanding(shown, 'player')).toBeUndefined();
  });

  it('is whole for the side that has to leave', () => {
    const shown = state(GameSide.Opponent);
    expect(shown.mission?.exit?.unitIds).toEqual(['red-1', 'red-2']);
    expect(missionStanding(shown, 'opponent')).toBe('0/1 Through');
  });

  it('names only the units of the own side that are still coming', () => {
    const coming = (audience: GameSide | 'watcher') =>
      Object.keys(state(audience).reinforcements ?? {});
    expect(coming(GameSide.Player)).toEqual(['blue-1', 'blue-2']);
    expect(coming('watcher')).toEqual([]);
  });
});
