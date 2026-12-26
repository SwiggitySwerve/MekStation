/** Which side marked a unit, in a battle of several sides. */
import type { IGameEvent, IGameState, IUnitGameState } from '@/types/gameplay';
import type { FogAudience, IFogContact } from '@/types/gameplay/FogView';

import { GameEventType, GameSide } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import {
  iNarcHomingTeams,
  narcPodTeams,
} from '@/utils/gameplay/missileGuidance';

import { UNTOLD_TEAM } from '../marks';
import { shownEvent } from '../shownEvents';
import { buildFogView, type IFogEventAudience } from '../stateView';
import { fogBattle, severalSidedBattle } from './fogBattle.test-helpers';

const { Player, Opponent, Third } = GameSide;

/** Marked by every side, as the state would hold it. */
const MARKS: Partial<IUnitGameState> = {
  tagDesignated: true,
  taggedBy: [Player, Opponent, Third],
  narcedBy: [Player, Opponent, Third],
  narcPods: [
    { teamId: Player, location: 'head' },
    { teamId: Opponent, location: 'left_arm' },
    { teamId: Third, location: 'right_arm' },
  ],
  iNarcPods: [
    { teamId: Player, podType: 'homing', location: 'head' },
    { teamId: Opponent, podType: 'ecm', location: 'left_arm' },
    { teamId: Third, podType: 'homing', location: 'right_arm' },
  ],
  pendingPods: [
    { marker: 'narc', teamId: Opponent, location: 'head' },
    { marker: 'inarc', teamId: Third, podType: 'haywire', location: 'head' },
  ],
};

/** `red-1` with those marks, as `audience` knows it; `aboard`: inside `red-2`. */
function known(
  record: readonly IGameEvent[],
  audience: FogAudience,
  aboard = false,
): IUnitGameState {
  const session = hydrateGameSessionFromEvents(
    record[0]!.gameId,
    record.slice(0, 40),
  );
  const { currentState } = session;
  const { 'red-1': red, ...others } = currentState.units;
  const marked = { ...red!, ...MARKS };
  const contact: IFogContact = { detail: 'exact', seen: true, turn: 1 };
  const { state } = buildFogView({
    flightInSight: (unit) => unit,
    opening: record[0]!.payload as never,
    session: {
      ...session,
      currentState: {
        ...currentState,
        units: aboard ? others : { ...others, 'red-1': marked },
        ...(aboard && {
          passengers: {
            'red-1': { carrierId: 'red-2', room: 0, space: 1, unit: marked },
          },
        }),
      },
    },
    audience,
    contacts:
      audience === Opponent ? {} : { 'red-1': contact, 'red-2': contact },
  });
  const { units, passengers } = state as unknown as IGameState;
  return aboard ? passengers!['red-1']!.unit : units['red-1']!;
}

describe('the marks on a unit', () => {
  const three = severalSidedBattle(3);

  it.each([
    ['its owner', Opponent, false],
    ['a side that knows it exactly', Player, false],
    ['a watcher', 'watcher', false],
    ['the owner of a passenger', Opponent, true],
    ['a side that knows the passenger exactly', Player, true],
    ['a watcher of the passenger', 'watcher', true],
  ] as const)(
    'do not tell %s which other side set them',
    (_, audience, aboard) => {
      const unit = known(three, audience, aboard);
      const own = audience === 'watcher' ? [] : [audience];
      expect(unit.tagDesignated).toBe(true);
      expect(unit.taggedBy).toEqual(own);
      expect([...new Set(unit.narcedBy)].sort()).toEqual(
        [...own, UNTOLD_TEAM].sort(),
      );
      const teams = [
        ...(unit.narcPods ?? []),
        ...(unit.iNarcPods ?? []),
        ...(unit.pendingPods ?? []),
      ].map(({ teamId }) => teamId);
      expect(new Set(teams)).toEqual(new Set([...own, UNTOLD_TEAM]));
    },
  );

  it('still say what sits where, and guide the own rounds', () => {
    const unit = known(three, Player);
    const without = (pods: readonly { teamId: string }[] = []) =>
      pods.map(({ teamId: _team, ...pod }) => pod);
    expect(without(unit.iNarcPods)).toEqual(without(MARKS.iNarcPods));
    expect(without(unit.narcPods)).toEqual(without(MARKS.narcPods));
    expect(narcPodTeams(unit)).toContain(Player);
    expect(iNarcHomingTeams(unit)).toContain(Player);
    expect(narcPodTeams(unit)).not.toContain(Third);
  });

  it('are whole where only one other side can have set them', () => {
    const { pendingPods: _own, ...seen } = MARKS;
    expect(known(fogBattle(), Player)).toMatchObject(seen);
    expect(known(fogBattle(), Opponent)).toMatchObject(MARKS);
  });
});

describe('the event of a mark', () => {
  const told = (
    type: GameEventType,
    payload: object,
    {
      sees = [],
      sides = [Player, Opponent, Third],
    }: {
      sees?: readonly string[];
      sides?: readonly GameSide[];
    } = {},
  ): object | undefined => {
    const owns = (id: string) => id === 'own';
    const audience: IFogEventAudience = {
      audience: Player,
      sides,
      owns,
      sees: (id) => owns(id) || sees.includes(id),
      saw: (id) => owns(id) || sees.includes(id),
      detail: () => 'exact',
      seesHex: () => true,
    };
    const event = { id: 'e', gameId: 'g', sequence: 1, turn: 1, type, payload };
    return shownEvent(event as unknown as IGameEvent, audience)?.payload;
  };
  const mark = {
    attackerId: 'foe',
    targetId: 'own',
    weaponId: 'narc',
    marker: 'narc',
    persistent: true,
    turn: 1,
    teamId: Third,
  };
  const MARKED = GameEventType.DesignatorMarkerApplied;

  it('names the side only with its shooter in sight', () => {
    expect(told(MARKED, mark)).toEqual({
      targetId: 'own',
      marker: 'narc',
      persistent: true,
      turn: 1,
    });
    expect(told(MARKED, mark, { sees: ['foe'] })).toEqual(mark);
  });

  it('names the side to itself, and where there is only one other', () => {
    const own = { ...mark, attackerId: 'own', targetId: 'foe', teamId: Player };
    expect(told(MARKED, own)).toHaveProperty('teamId', Player);
    expect(
      told(
        MARKED,
        { ...mark, teamId: Opponent },
        { sides: [Player, Opponent] },
      ),
    ).toHaveProperty('teamId', Opponent);
  });

  it.each([
    GameEventType.PhysicalAttackDeclared,
    GameEventType.PhysicalAttackResolved,
  ])('does not name the side of a pod that %s brushes off', (type) => {
    const pod = { podType: 'ecm', location: 'head' };
    const brush = {
      attackerId: 'own',
      targetId: 'own',
      attackType: 'brush-off',
    };
    const selected = (teamId: GameSide) =>
      told(type, { ...brush, selectedINarcPod: { ...pod, teamId } });
    expect(selected(Third)).toMatchObject({
      selectedINarcPod: { ...pod, teamId: UNTOLD_TEAM },
    });
    expect(selected(Player)).toMatchObject({
      selectedINarcPod: { ...pod, teamId: Player },
    });
  });
});
