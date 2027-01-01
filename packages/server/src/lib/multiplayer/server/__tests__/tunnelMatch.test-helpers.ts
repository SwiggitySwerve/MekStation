/**
 * A hosted match of two players on a map with one tunnel. `guest` has a platoon
 * (`unit-guest`) in an entrance and a 'Mech, `host` a 'Mech, and the game
 * master `gm` holds no side. `eyes` only watches.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GamePhase, GameSide } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { openPage, ridge, watching } from './comparedBattles.test-helpers';
import {
  CrewBattle,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

const PLATOON = 'infantry:foot-platoon-rifle';
const MECH = 'atlas-as7-d';

export const MOLE = 'unit-guest';
export const FRIEND = 'unit-guest-2';
export const EYES = ['host', 'eyes'] as const;

/** Where the platoon stands, two exits two turns away and one three. */
export const ENTRANCE: IHexCoordinate = { q: -2, r: -9 };
export const NEAR: IHexCoordinate = { q: -2, r: -5 };
export const EAST: IHexCoordinate = { q: 6, r: -9 };
export const FAR: IHexCoordinate = { q: 10, r: -4 };

export const TUNNEL: ITunnel = {
  id: 'north',
  name: 'Tunnel North',
  size: 'hatch',
  entrances: [ENTRANCE, NEAR, EAST, FAR],
};

/** Lays the tunnel and its bunkers on the map the match is about to open with. */
export function layTunnel(grid: IHexGrid): void {
  const hexes = grid.hexes as Map<
    string,
    NonNullable<ReturnType<IHexGrid['hexes']['get']>>
  >;
  for (const { q, r } of TUNNEL.entrances) {
    const key = coordToKey({ q, r });
    hexes.set(key, {
      ...hexes.get(key)!,
      terrain: terrainStringFromFeatures([bunkerAt(q, r)]),
    });
  }
  Object.assign(grid, { tunnels: [TUNNEL] });
}

export interface ITunnelMatch {
  readonly fog?: boolean;
  /** A ridge between the sides: nobody sees the other's half. */
  readonly unseen?: boolean;
  /** Six phases in place of alternating turns. */
  readonly sixPhases?: boolean;
  /** Two more platoons of `guest`, which fill the hex they start in. */
  readonly crowdAt?: IHexCoordinate;
  readonly turnLimit?: number;
  readonly options?: ICrewOptions;
}

const unit = (
  unitId: string,
  unitRef: string,
  ownerPlayerId: 'host' | 'guest',
) => ({
  unitId,
  unitRef,
  side: ownerPlayerId === 'host' ? ('player' as const) : ('opponent' as const),
  ownerPlayerId,
});

/** Puts units where a test wants them; the battle chooses where they start. */
export async function place(
  running: CrewBattle,
  places: Readonly<Record<string, IHexCoordinate>>,
): Promise<void> {
  for (const [unitId, position] of Object.entries(places)) {
    if (!running.state.units[unitId]) continue;
    const { facing } = running.state.units[unitId];
    await running.record((game) =>
      createGmCorrectionAppliedEvent(game, {
        family: 'position-facing',
        unitId,
        position,
        facing,
        secondaryFacing: facing,
      }),
    );
  }
  // That writes to the record alone, so the pages are opened again.
  for (const id of Array.from(running.sockets.keys())) {
    await running.drop(id);
    await openPage(running, id);
  }
}

export async function openTunnelMatch({
  fog,
  unseen,
  sixPhases,
  crowdAt,
  turnLimit = 12,
  options,
}: ITunnelMatch = {}): Promise<CrewBattle> {
  const running = await CrewBattle.open({
    versus: true,
    separateGm: true,
    mapRadius: 12,
    turnLimit,
    sealedUntilPhaseClose: sixPhases,
    units: [
      unit('unit-host', MECH, 'host'),
      unit(MOLE, PLATOON, 'guest'),
      unit(FRIEND, MECH, 'guest'),
      ...(crowdAt
        ? [unit('crowd-1', PLATOON, 'guest'), unit('crowd-2', PLATOON, 'guest')]
        : []),
    ],
    terrain: (grid) => {
      if (unseen) ridge(grid);
      layTunnel(grid);
    },
    ...options,
    meta: (meta): IMatchMeta => {
      const own: IMatchMeta = {
        ...meta,
        config: {
          ...meta.config,
          optionalRules: [MEKSTATION_TUNNELS],
          ...(fog ? { fogOfWar: true } : {}),
        },
        seats: watching(meta.seats, 'gm', 'eyes'),
      };
      return options?.meta?.(own) ?? own;
    },
  });
  const places: Readonly<Record<string, IHexCoordinate>> = {
    // In sight of every entrance but the far one, or behind the ridge.
    'unit-host': { q: -2, r: unseen ? 5 : -1 },
    [MOLE]: ENTRANCE,
    [FRIEND]: { q: 2, r: -10 },
    ...(crowdAt && { 'crowd-1': crowdAt, 'crowd-2': crowdAt }),
  };
  await place(running, places);
  return running;
}

/** The order; `exit` is typed loosely so that a test can send a wrong one. */
export const goBelow = (
  exit: unknown,
  unitId: string = MOLE,
): IIntent['intent'] =>
  ({ kind: 'EnterTunnel', unitId, exit }) as IIntent['intent'];

const playerOf = ({ state }: CrewBattle, unitId: string): string =>
  state.units[unitId]?.side === GameSide.Player ? 'host' : 'guest';

/** One step: whoever is to act passes, or the phase ends. */
export async function step(running: CrewBattle): Promise<void> {
  const winner = pendingInitiativeWinner(running.host.getSessionForTests());
  // In six phases the end of a phase settles who has not acted.
  const activeUnitId = running.state.sequencedTurns
    ? campaignActivation(running.host.getSessionForTests())
    : null;
  const answer = winner
    ? await running.order(winner === GameSide.Player ? 'host' : 'guest', {
        kind: 'AdvancePhase',
        firstMover: GameSide.Opponent,
      })
    : activeUnitId
      ? await running.pass(playerOf(running, activeUnitId), activeUnitId)
      : await running.order('host', { kind: 'AdvancePhase' });
  expect(refusals(answer)).toEqual([]);
}

export async function playUntil(
  running: CrewBattle,
  done: () => boolean,
): Promise<void> {
  for (let steps = 0; !done(); steps += 1) {
    if (steps > 200) throw new Error('The battle never got there');
    await step(running);
  }
}

/** To the moment the platoon may move. */
export const untilItMoves = (running: CrewBattle): Promise<void> =>
  playUntil(
    running,
    () =>
      running.state.phase === GamePhase.Movement &&
      (!running.state.sequencedTurns || running.activeUnitId === MOLE),
  );

/** To the last moment before the units due in `turn` come up. */
export const untilEndOf = (running: CrewBattle, turn: number): Promise<void> =>
  playUntil(
    running,
    () => running.state.turn === turn && running.state.phase === GamePhase.End,
  );
