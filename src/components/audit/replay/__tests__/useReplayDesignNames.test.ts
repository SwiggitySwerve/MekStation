import { render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { QuickGameReplayPanel } from '@/components/quickgame/QuickGameReplayPanel';
import { GameEventType, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSession';

import {
  useNamedReplayMap,
  useReplayDesignNames,
} from '../useReplayDesignNames';

interface IRecordedUnit {
  readonly name: string;
  readonly unitRef: string;
  readonly side?: GameSide;
}

/** A battle in which every unit falls prone, as campaign launches record it. */
function battle(...recorded: readonly IRecordedUnit[]): readonly IGameEvent[] {
  const units = recorded.map((unit, index) => ({
    id: `unit-${index}`,
    side: GameSide.Player,
    ...unit,
  }));
  const event = (type: GameEventType, sequence: number, payload: object) => ({
    id: `event-${sequence}`,
    gameId: 'game',
    sequence,
    turn: 1,
    type,
    payload,
  });
  return [
    event(GameEventType.GameCreated, 0, {
      config: { contractId: 'contract-1' },
      units,
    }),
    ...units.map(({ id }, index) =>
      event(GameEventType.PilotHit, index + 1, { unitId: id, totalWounds: 1 }),
    ),
  ] as unknown as readonly IGameEvent[];
}

const withDesignNames = (events: readonly IGameEvent[]) =>
  renderHook(() => useReplayDesignNames(events)).result.current;

const openingNames = (events: readonly IGameEvent[]) =>
  (events[0].payload as { units: { name: string }[] }).units.map(
    ({ name }) => name,
  );

const ENEMY = {
  name: 'hunchback-hbk-4g',
  unitRef: 'hunchback-hbk-4g',
  side: GameSide.Opponent,
};
const OWN = { name: 'MechWarrior 1', unitRef: 'locust-lct-1v' };

describe("a campaign battle's replay names", () => {
  it("shows 'Mech names in the log and leaves the recording as it is", () => {
    const recorded = battle(ENEMY, OWN);
    const before = JSON.stringify(recorded);
    const named = withDesignNames(recorded);

    expect(openingNames(named)).toEqual([
      'Hunchback HBK-4G',
      'Locust LCT-1V (MechWarrior 1)',
    ]);
    const actors = replayLog(named)
      .flatMap(({ rows }) => rows)
      .flatMap(({ actor }) => actor?.name ?? []);
    expect(actors).toEqual(['Hunchback', 'Locust']);
    expect(named.slice(1)).toEqual(recorded.slice(1));
    expect(JSON.stringify(recorded)).toBe(before);
  });

  it('tells the map the design apart from the pilot', () => {
    const recorded = battle(ENEMY, OWN);
    const { result } = renderHook(() =>
      useNamedReplayMap(recorded, useReplayDesignNames(recorded), 0),
    );
    expect(
      result.current.tokens.map(({ name, designName, designation }) => [
        name,
        designName,
        designation,
      ]),
    ).toEqual([
      ['Hunchback HBK-4G', 'Hunchback HBK-4G', 'HH4'],
      ['Locust LCT-1V (MechWarrior 1)', 'Locust LCT-1V', 'LL1'],
    ]);
  });

  // The battles above are of the oldest kind, whose opening nobody checks.
  it('opens a battle recorded by the present version', () => {
    const { events } = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
        contractId: 'contract-1',
      },
      [ENEMY, { ...OWN, side: GameSide.Player }].map((unit, index) => ({
        ...unit,
        id: `unit-${index}`,
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
      })),
    );
    render(
      createElement(QuickGameReplayPanel, {
        gameId: 'game',
        events,
        title: 'Replay',
        returnTo: 'library',
        onClose: jest.fn(),
      }),
    );
    expect(screen.queryByTestId('unit-token-unit-1')).not.toBeNull();
  });

  it('returns the same events when every unit is already named', () => {
    const recorded = battle(
      { name: 'Locust LCT-1V', unitRef: 'locust-lct-1v' },
      // Its own id for a name: the recording does not say what it is.
      { name: 'unit-1', unitRef: 'locust-lct-1v' },
    );
    expect(withDesignNames(recorded)).toBe(recorded);
  });

  it('leaves the names of a battle outside a campaign alone', () => {
    const [opening, ...rest] = battle(OWN);
    const { units } = opening.payload as { units: unknown };
    const quick = [
      { ...opening, payload: { config: {}, units } },
      ...rest,
    ] as unknown as readonly IGameEvent[];
    expect(withDesignNames(quick)).toBe(quick);
  });
});
