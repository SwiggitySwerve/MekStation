/**
 * Hosted movement capabilities for the networked planner: derived on the
 * client from the opening roster the viewer already holds, with the same
 * adaptation and projection the host uses, one unit at a time.
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type {
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import {
  deriveHostedBattleRoster,
  type DeriveAdaptedUnits,
  type IHostedMovementPorts,
} from '@/lib/multiplayer/hostedMovementCapabilities';
import {
  readCoopAssignedCatalogUnits,
  useCoopAssignedCatalogUnits,
} from '@/pages-modules/multiplayer/coopAssignedCatalogUnits';
import { useHostedBattleRoster } from '@/pages-modules/multiplayer/useHostedMovementCapabilities';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';

const DIGEST = 'a'.repeat(64);

function unit(
  id: string,
  side: GameSide,
  unitRef: string,
  extra: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
    ...extra,
  } as IGameUnit;
}

function session(
  units: readonly IGameUnit[],
  overrides: { id?: string; sequenced?: boolean; campaignId?: string } = {},
): IGameSession {
  return {
    id: overrides.id ?? 'match-1',
    config: { campaignId: overrides.campaignId ?? 'campaign-1' },
    units,
    events: [],
    currentState: {
      ...(overrides.sequenced === false ? {} : { sequencedTurns: true }),
      units: {},
    },
  } as unknown as IGameSession;
}

function adapted(id: string, walkMP: number): IAdaptedUnit {
  return { id, walkMP, runMP: walkMP + 2, jumpMP: 0 } as IAdaptedUnit;
}

function assignment(
  sessionUnitId: string,
  unitRef: string,
): IAssignedCatalogUnit {
  return {
    sessionUnitId,
    unit: { unitId: sessionUnitId, unitRef, unitSource: 'canonical' },
    digest: DIGEST,
  };
}

const NONE = { kind: 'none' } as const;

function ports(derive: jest.Mock): IHostedMovementPorts {
  return { deriveAdaptedUnits: derive as unknown as DeriveAdaptedUnits };
}

/** A derive port that answers each one-unit slice with fixed walk MP. */
function walkingDerive(walkById: Record<string, number>): jest.Mock {
  return jest.fn(async (slice: IGameSession) =>
    slice.units.map((entry) => adapted(entry.id, walkById[entry.id] ?? 1)),
  );
}

const SNAPSHOT = { id: 'custom-hunter' } as unknown as NonNullable<
  IGameUnit['customUnitDefinition']
>;

/** The capability map of the roster one mirrored battle derives. */
async function deriveCapabilities(
  ...args: Parameters<typeof deriveHostedBattleRoster>
) {
  return (await deriveHostedBattleRoster(...args)).capabilities;
}

describe('hosted movement capabilities', () => {
  it('projects only the viewer side, one unit per derivation, with live custom reads refused', async () => {
    const derive = walkingDerive({ own: 4, ally: 5 });
    const s = session([
      unit('own', GameSide.Player, 'mech:atlas'),
      unit('enemy', GameSide.Opponent, 'mech:locust'),
      unit('ally', GameSide.Player, 'mech:wasp'),
    ]);

    const result = await deriveCapabilities(
      s,
      GameSide.Player,
      NONE,
      ports(derive),
    );

    expect([...result.keys()]).toEqual(['own', 'ally']);
    expect(result.get('own')).toEqual(toMovementCapability(adapted('own', 4)));
    expect(derive).toHaveBeenCalledTimes(2);
    for (const [slice, readCustom, assignments] of derive.mock.calls) {
      expect((slice as IGameSession).units).toHaveLength(1);
      expect((slice as IGameSession).units[0].side).toBe(GameSide.Player);
      expect(assignments).toBeUndefined();
      expect(
        await (readCustom as (id: string) => unknown)('custom-x'),
      ).toBeNull();
    }
  });

  it('isolates a unit whose data cannot be adapted', async () => {
    const derive = jest.fn(async (slice: IGameSession) => {
      if (slice.units[0].id === 'broken') throw new Error('no data');
      return [adapted(slice.units[0].id, 3)];
    });
    const result = await deriveCapabilities(
      session([
        unit('broken', GameSide.Player, 'mech:atlas'),
        unit('fine', GameSide.Player, 'mech:wasp'),
      ]),
      GameSide.Player,
      NONE,
      ports(derive),
    );
    expect([...result.keys()]).toEqual(['fine']);
  });

  it('leaves out a catalog miss rather than inventing MP', async () => {
    const derive = jest.fn(async () => []);
    const result = await deriveCapabilities(
      session([unit('gone', GameSide.Player, 'mech:removed')]),
      GameSide.Player,
      NONE,
      ports(derive),
    );
    expect(result.size).toBe(0);
  });

  it('never reads a custom unit that carries no recorded snapshot', async () => {
    const derive = walkingDerive({ recorded: 6 });
    const result = await deriveCapabilities(
      session([
        unit('redacted', GameSide.Player, 'custom-hunter'),
        unit('recorded', GameSide.Player, 'custom-hunter', {
          customUnitDefinition: SNAPSHOT,
        }),
      ]),
      GameSide.Player,
      NONE,
      ports(derive),
    );
    expect([...result.keys()]).toEqual(['recorded']);
    expect(derive).toHaveBeenCalledTimes(1);
    expect((derive.mock.calls[0][0] as IGameSession).units[0].id).toBe(
      'recorded',
    );
  });

  it('passes a unit only its own assigned copies', async () => {
    const derive = walkingDerive({ bound: 3, plain: 4 });
    const bound = assignment('bound', 'mech:atlas');
    await deriveCapabilities(
      session([
        unit('bound', GameSide.Player, 'mech:atlas'),
        unit('plain', GameSide.Player, 'mech:wasp'),
      ]),
      GameSide.Player,
      { kind: 'listed', units: [bound, assignment('enemy', 'mech:locust')] },
      ports(derive),
    );
    const byUnit = new Map(
      derive.mock.calls.map((call) => [
        (call[0] as IGameSession).units[0].id,
        call[2],
      ]),
    );
    expect(byUnit.get('bound')).toEqual([bound]);
    expect(byUnit.get('plain')).toBeUndefined();
  });

  it('withholds built-ins when the assigned list could not be read, but keeps recorded snapshots', async () => {
    const derive = walkingDerive({ custom: 5 });
    const result = await deriveCapabilities(
      session([
        unit('builtin', GameSide.Player, 'mech:atlas'),
        unit('custom', GameSide.Player, 'custom-hunter', {
          customUnitDefinition: SNAPSHOT,
        }),
      ]),
      GameSide.Player,
      { kind: 'unknown' },
      ports(derive),
    );
    expect([...result.keys()]).toEqual(['custom']);
    expect(derive).toHaveBeenCalledTimes(1);
  });

  it('derives nothing for a spectator', async () => {
    const derive = walkingDerive({ own: 4 });
    const units = [unit('own', GameSide.Player, 'mech:atlas')];
    expect(
      (await deriveCapabilities(session(units), null, NONE, ports(derive)))
        .size,
    ).toBe(0);
    expect(derive).not.toHaveBeenCalled();
  });

  it("derives only the player's own units in a battle from before units took turns", async () => {
    const derive = walkingDerive({ own: 4, foe: 6 });
    const result = await deriveCapabilities(
      session(
        [
          unit('own', GameSide.Player, 'mech:atlas'),
          unit('foe', GameSide.Opponent, 'mech:atlas'),
        ],
        { sequenced: false },
      ),
      GameSide.Player,
      NONE,
      ports(derive),
    );
    expect([...result.keys()]).toEqual(['own']);
    // The other side is not even asked for.
    expect(JSON.stringify(derive.mock.calls)).not.toContain('foe');
  });

  it('never falls back to the catalog when an assigned copy cannot be verified', async () => {
    const readAssigned = jest.fn(async () => ({
      kind: 'refused' as const,
      message: 'not readable here',
    }));
    const derive: DeriveAdaptedUnits = (slice, readCustom, assignments) =>
      deriveAdaptedUnitsFromSession(
        slice,
        readCustom,
        assignments,
        readAssigned,
      );
    const result = await deriveCapabilities(
      session([unit('bound', GameSide.Player, 'mech:atlas-as7-d')]),
      GameSide.Player,
      { kind: 'listed', units: [assignment('bound', 'mech:atlas-as7-d')] },
      { deriveAdaptedUnits: derive },
    );
    expect(readAssigned).toHaveBeenCalledTimes(1);
    expect(result.size).toBe(0);
  });
});

describe('useHostedBattleRoster', () => {
  it('supplies only the seated side’s weapons and drops them immediately on a seat change', async () => {
    const s = session([
      unit('p', GameSide.Player, 'mech:atlas'),
      unit('o', GameSide.Opponent, 'mech:locust'),
    ]);
    const derive = jest.fn(async (slice: IGameSession) => {
      const { id } = slice.units[0];
      return [
        { ...adapted(id, 4), weapons: [{ id: id + '-gun' }] },
        adapted('unrequested', 10),
      ];
    });
    const p = ports(derive);
    const { result, rerender } = renderHook(
      ({ viewer }) =>
        useHostedBattleRoster({
          session: s,
          viewer,
          assigned: NONE,
          ports: p,
        }),
      { initialProps: { viewer: GameSide.Player as GameSide | null } },
    );
    await waitFor(() =>
      expect(result.current?.playerAdapted.map((u) => u.weapons[0].id)).toEqual(
        ['p-gun'],
      ),
    );
    expect([...result.current!.capabilities.keys()]).toEqual(['p']);
    rerender({ viewer: GameSide.Opponent });
    expect(result.current).toBeUndefined();
    await waitFor(() =>
      expect(result.current?.playerAdapted.map((u) => u.weapons[0].id)).toEqual(
        ['o-gun'],
      ),
    );
    rerender({ viewer: null });
    expect(result.current).toBeUndefined();
    expect(derive).toHaveBeenCalledTimes(2);
  });

  function deferredDerive() {
    const pending: Array<{
      slice: IGameSession;
      resolve: (units: IAdaptedUnit[]) => void;
    }> = [];
    const derive = jest.fn(
      (slice: IGameSession) =>
        new Promise<IAdaptedUnit[]>((resolve) => {
          pending.push({ slice, resolve });
        }),
    );
    return { derive, pending };
  }

  it('keeps one stable map across mirror churn with the same opening', async () => {
    const derive = walkingDerive({ own: 4 });
    const p = ports(derive);
    const units = [unit('own', GameSide.Player, 'mech:atlas')];
    const { result, rerender } = renderHook(
      ({ s }) =>
        useHostedBattleRoster({
          session: s,
          viewer: GameSide.Player,
          assigned: NONE,
          ports: p,
        })?.capabilities,
      { initialProps: { s: session(units) } },
    );
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current?.get('own')?.walkMP).toBe(4));
    const first = result.current;

    rerender({ s: session([...units]) });
    rerender({ s: session(units.map((entry) => ({ ...entry }))) });
    expect(result.current).toBe(first);
    expect(derive).toHaveBeenCalledTimes(1);
  });

  it('drops a stale derivation that settles after the match changed', async () => {
    const { derive, pending } = deferredDerive();
    const p = ports(derive);
    const { result, rerender } = renderHook(
      ({ s }) =>
        useHostedBattleRoster({
          session: s,
          viewer: GameSide.Player,
          assigned: NONE,
          ports: p,
        })?.capabilities,
      {
        initialProps: {
          s: session([unit('old', GameSide.Player, 'mech:atlas')], {
            id: 'match-old',
          }),
        },
      },
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    rerender({
      s: session([unit('new', GameSide.Player, 'mech:wasp')], {
        id: 'match-new',
      }),
    });
    await waitFor(() => expect(pending).toHaveLength(2));

    await act(async () => {
      pending[0].resolve([adapted('old', 9)]);
    });
    expect(result.current).toBeUndefined();

    await act(async () => {
      pending[1].resolve([adapted('new', 2)]);
    });
    expect([...(result.current?.keys() ?? [])]).toEqual(['new']);
  });

  it('shows nothing from a previous viewer while a new derivation runs', async () => {
    const { derive, pending } = deferredDerive();
    const p = ports(derive);
    const s = session([
      unit('p1', GameSide.Player, 'mech:atlas'),
      unit('o1', GameSide.Opponent, 'mech:wasp'),
    ]);
    const { result, rerender } = renderHook(
      ({ viewer }) =>
        useHostedBattleRoster({
          session: s,
          viewer,
          assigned: NONE,
          ports: p,
        })?.capabilities,
      { initialProps: { viewer: GameSide.Player as GameSide | null } },
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0].resolve([adapted('p1', 4)]);
    });
    expect(result.current?.has('p1')).toBe(true);

    rerender({ viewer: GameSide.Opponent });
    expect(result.current).toBeUndefined();
    rerender({ viewer: null });
    expect(result.current).toBeUndefined();
    expect(derive).toHaveBeenCalledTimes(2);
  });

  it('waits for the assigned list before deriving', async () => {
    const derive = walkingDerive({ own: 4 });
    const p = ports(derive);
    const s = session([unit('own', GameSide.Player, 'mech:atlas')]);
    const { result, rerender } = renderHook(
      ({ assigned }) =>
        useHostedBattleRoster({
          session: s,
          viewer: GameSide.Player,
          assigned,
          ports: p,
        })?.capabilities,
      {
        initialProps: {
          assigned: null as Parameters<
            typeof useHostedBattleRoster
          >[0]['assigned'],
        },
      },
    );
    expect(result.current).toBeUndefined();
    expect(derive).not.toHaveBeenCalled();
    rerender({ assigned: NONE });
    await waitFor(() => expect(result.current?.has('own')).toBe(true));
  });
});

describe('co-op assigned catalog units', () => {
  function response(status: number, body: unknown): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as Response;
  }
  const listed = [assignment('u1', 'mech:atlas')];

  it('reads the recorded list from the participant match metadata', async () => {
    const fetchImpl = jest.fn(async () =>
      response(200, {
        meta: { coopMission: { assignedCatalogUnits: listed } },
      }),
    );
    await expect(
      readCoopAssignedCatalogUnits('coop-1', 'wire', fetchImpl),
    ).resolves.toEqual({ kind: 'listed', units: listed });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/api/multiplayer/matches/coop-1');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer wire',
    );
  });

  it('treats a mission recorded without the list as none', async () => {
    const fetchImpl = jest.fn(async () =>
      response(200, { meta: { coopMission: {} } }),
    );
    await expect(
      readCoopAssignedCatalogUnits('coop-1', 'wire', fetchImpl),
    ).resolves.toEqual({ kind: 'none' });
  });

  it.each([
    ['a refused read', response(401, {})],
    ['metadata without a mission', response(200, { meta: {} })],
    [
      'a malformed list',
      response(200, { meta: { coopMission: { assignedCatalogUnits: [1] } } }),
    ],
  ])('treats %s as unknown', async (_label, answer) => {
    await expect(
      readCoopAssignedCatalogUnits('coop-1', 'wire', async () => answer),
    ).resolves.toEqual({ kind: 'unknown' });
  });

  it('treats a transport failure as unknown', async () => {
    await expect(
      readCoopAssignedCatalogUnits('coop-1', 'wire', async () => {
        throw new Error('offline');
      }),
    ).resolves.toEqual({ kind: 'unknown' });
  });

  it('fetches only when enabled and drops an answer for another match', async () => {
    const answers: Array<(value: Response) => void> = [];
    const fetchImpl = jest.fn(
      () => new Promise<Response>((resolve) => answers.push(resolve)),
    ) as unknown as typeof fetch;
    const { result, rerender } = renderHook(
      ({ matchId, enabled }) =>
        useCoopAssignedCatalogUnits({
          matchId,
          wireToken: 'wire',
          enabled,
          fetchImpl,
        }),
      { initialProps: { matchId: 'coop-1', enabled: false } },
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.current).toBeNull();

    rerender({ matchId: 'coop-1', enabled: true });
    await waitFor(() => expect(answers).toHaveLength(1));
    rerender({ matchId: 'coop-2', enabled: true });
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => {
      answers[0](
        response(200, {
          meta: { coopMission: { assignedCatalogUnits: listed } },
        }),
      );
    });
    expect(result.current).toBeNull();
    await act(async () => {
      answers[1](response(200, { meta: { coopMission: {} } }));
    });
    expect(result.current).toEqual({ kind: 'none' });
  });

  it('never shows one match or bearer list for another', async () => {
    const answers: Array<(value: Response) => void> = [];
    const fetchImpl = jest.fn(
      () => new Promise<Response>((resolve) => answers.push(resolve)),
    ) as unknown as typeof fetch;
    const { result, rerender } = renderHook(
      ({ matchId, wireToken }) =>
        useCoopAssignedCatalogUnits({
          matchId,
          wireToken,
          enabled: true,
          fetchImpl,
        }),
      { initialProps: { matchId: 'coop-1', wireToken: 'wire' } },
    );
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => {
      answers[0](
        response(200, {
          meta: { coopMission: { assignedCatalogUnits: listed } },
        }),
      );
    });
    expect(result.current).toEqual({ kind: 'listed', units: listed });

    rerender({ matchId: 'coop-2', wireToken: 'wire' });
    expect(result.current).toBeNull();
    rerender({ matchId: 'coop-1', wireToken: 'other-wire' });
    expect(result.current).toBeNull();
  });
});
