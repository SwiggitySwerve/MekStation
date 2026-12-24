import { renderHook, waitFor } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { GameEventType, GameSide } from '@/types/gameplay';

import { useReplayDesignNames, withDesignNames } from '../useReplayDesignNames';

const getById = jest.fn();
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getById }),
}));

interface IRecordedUnit {
  readonly name: string;
  readonly unitRef: string;
  readonly side?: GameSide;
  readonly customUnitDefinition?: object;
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

beforeEach(() => {
  getById.mockReset().mockResolvedValue(null);
});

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

  it('names a refitted unit by the design it was launched with', () => {
    const refitted = {
      name: 'Ari Voss',
      unitRef: 'custom-1',
      customUnitDefinition: { chassis: 'Griffin', variant: 'GRF-X' },
    };
    expect(openingNames(withDesignNames(battle(refitted)))).toEqual([
      'Griffin GRF-X (Ari Voss)',
    ]);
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

  it('looks other designs up in the catalog', async () => {
    getById.mockResolvedValue({
      chassis: 'Griffin',
      // As a stock design's file has it.
      model: 'GRF-1N',
      tonnage: 55,
    });
    const recorded = battle(ENEMY, {
      name: 'MechWarrior 2',
      unitRef: 'griffin-grf-1n',
    });
    const { result } = renderHook(() => useReplayDesignNames(recorded));
    await waitFor(() =>
      expect(openingNames(result.current)).toEqual([
        'Hunchback HBK-4G',
        'Griffin GRF-1N (MechWarrior 2)',
      ]),
    );
    expect(getById.mock.calls).toEqual([['griffin-grf-1n']]);
  });
});
