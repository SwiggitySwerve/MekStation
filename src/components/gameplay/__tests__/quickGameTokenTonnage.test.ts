/**
 * Display-only miniature mass for a live interactive Quick Game: when the
 * gameplay session omits a unit's tonnage, the matching Quick Game roster
 * entry supplies it, only after the match, the roster instance, the design
 * and the side all agree.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import type { IGameSession } from '@/types/gameplay';
import type {
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame/QuickGameInterfaces';

import { GameSide, GameStatus } from '@/types/gameplay';

import { buildQuickGameTonnageFallback } from '../quickGameTokenTonnage';

function rosterUnit(
  instanceId: string,
  sourceUnitId: string,
  tonnage: number,
): IQuickGameUnit {
  return { instanceId, sourceUnitId, tonnage } as unknown as IQuickGameUnit;
}

function quickGame(
  overrides: Partial<IQuickGameInstance> = {},
): IQuickGameInstance {
  return {
    id: 'quick-1',
    status: GameStatus.Active,
    events: [],
    activeTacticalSession: { id: 'match-1', mode: 'interactive' },
    playerForce: {
      units: [rosterUnit('unit-a', 'wolverine-wvr-6r', 55)],
    },
    opponentForce: {
      units: [
        rosterUnit('unit-b', 'wasp-wsp-1a', 20),
        rosterUnit('unit-c', 'wasp-wsp-1a', 20),
      ],
    },
    ...overrides,
  } as unknown as IQuickGameInstance;
}

function session(
  units: readonly Partial<IGameSession['units'][number]>[] = [
    { id: 'unit-a', unitRef: 'wolverine-wvr-6r', side: GameSide.Player },
    { id: 'unit-b', unitRef: 'wasp-wsp-1a', side: GameSide.Opponent },
    { id: 'unit-c', unitRef: 'wasp-wsp-1a', side: GameSide.Opponent },
  ],
  id = 'match-1',
): IGameSession {
  return { id, events: [], units } as unknown as IGameSession;
}

describe('buildQuickGameTonnageFallback', () => {
  it('supplies roster tonnage for matching units that omit it', () => {
    expect(buildQuickGameTonnageFallback(quickGame(), session())).toEqual({
      'unit-a': 55,
      'unit-b': 20,
      'unit-c': 20,
    });
  });

  it('supplies nothing for another match', () => {
    expect(
      buildQuickGameTonnageFallback(quickGame(), session(undefined, 'other')),
    ).toEqual({});
  });

  it('supplies nothing without a live interactive tactical session', () => {
    expect(
      buildQuickGameTonnageFallback(
        quickGame({ activeTacticalSession: null }),
        session(),
      ),
    ).toEqual({});
    expect(
      buildQuickGameTonnageFallback(
        quickGame({
          activeTacticalSession: { id: 'match-1', mode: 'spectator' },
        }),
        session(),
      ),
    ).toEqual({});
    expect(buildQuickGameTonnageFallback(null, session())).toEqual({});
    expect(buildQuickGameTonnageFallback(quickGame(), null)).toEqual({});
  });

  it('requires the roster instance, design and side to agree', () => {
    const fallback = buildQuickGameTonnageFallback(
      quickGame(),
      session([
        { id: 'unit-x', unitRef: 'wolverine-wvr-6r', side: GameSide.Player },
        { id: 'unit-b', unitRef: 'locust-lct-1v', side: GameSide.Opponent },
        { id: 'unit-c', unitRef: 'wasp-wsp-1a', side: GameSide.Player },
      ]),
    );
    expect(fallback).toEqual({});
  });

  it('never overrides a tonnage the session already carries', () => {
    const fallback = buildQuickGameTonnageFallback(
      quickGame(),
      session([
        {
          id: 'unit-a',
          unitRef: 'wolverine-wvr-6r',
          side: GameSide.Player,
          tonnage: 55,
        },
      ]),
    );
    expect(fallback).toEqual({});
  });

  it('drops roster tonnage that is not a finite positive number', () => {
    const fallback = buildQuickGameTonnageFallback(
      quickGame({
        playerForce: {
          units: [rosterUnit('unit-a', 'wolverine-wvr-6r', Number.NaN)],
        } as unknown as IQuickGameInstance['playerForce'],
        opponentForce: {
          units: [
            rosterUnit('unit-b', 'wasp-wsp-1a', 0),
            rosterUnit('unit-c', 'wasp-wsp-1a', -20),
          ],
        } as unknown as IQuickGameInstance['opponentForce'],
      }),
      session(),
    );
    expect(fallback).toEqual({});
  });

  it('drops an ambiguous roster instance listed twice', () => {
    const fallback = buildQuickGameTonnageFallback(
      quickGame({
        playerForce: {
          units: [
            rosterUnit('unit-a', 'wolverine-wvr-6r', 55),
            rosterUnit('unit-a', 'wolverine-wvr-6r', 55),
          ],
        } as unknown as IQuickGameInstance['playerForce'],
      }),
      session(),
    );
    expect(fallback).toEqual({ 'unit-b': 20, 'unit-c': 20 });
  });
});
