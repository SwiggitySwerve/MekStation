/**
 * How smooth the battle map is on this device: a hosted match between two
 * computer sides, and the frame times of whatever the finger does. Open
 * `/e2e/phone-map?units=8&radius=14&hidden=1` in a build with the E2E flags.
 * It holds no connection and stores nothing.
 */
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { IAdaptedUnit } from '@/engine/types';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { GameEngine } from '@/engine/GameEngine';
import { projectActiveUnitId } from '@/hooks/gameplay/phaseQueueProjection';
import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { FOG_FRAME_TYPE } from '@/types/gameplay/FogView';
import {
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { createGridFromTerrainPreset } from '@/utils/gameplay/sessionTerrain';

const isTestEnv =
  process.env.NODE_ENV === 'development' ||
  process.env.NODE_ENV === 'test' ||
  process.env.NEXT_PUBLIC_E2E_MODE === 'true';

const PLAYER = 'pid_player';
const SEATS: readonly IMatchSeat[] = (
  [
    ['Alpha', PLAYER],
    ['Bravo', 'pid_opponent'],
  ] as const
).map(([side, playerId]) => ({
  slotId: `${side.toLowerCase()}-1`,
  side,
  seatNumber: 1,
  occupant: { playerId, displayName: side },
  kind: 'human',
  ready: true,
}));

const DESIGNS = [
  ['Atlas', 'atlas-as7-d', 3, 5],
  ['Marauder', 'marauder-mad-3r', 4, 6],
  ['Wasp', 'wasp-wsp-1a', 6, 9],
  ['Thunderbolt', 'thunderbolt-tdr-5s', 4, 6],
] as const;

function mech(side: GameSide, index: number, lance: number, row: number) {
  const [name, unitRef, walkMP, runMP] = DESIGNS[index % DESIGNS.length];
  const id = `${side}-${index + 1}`;
  const mine = side === GameSide.Player;
  const q = (index - (lance - 1) / 2) * 2 + (mine ? -row / 2 : row / 2);
  const armor = {
    head: 9,
    center_torso: 31,
    left_torso: 22,
    right_torso: 22,
    left_arm: 17,
    right_arm: 17,
    left_leg: 21,
    right_leg: 21,
  };
  const adapted: IAdaptedUnit = {
    id,
    side,
    position: { q: Math.round(q), r: mine ? row : -row },
    facing: mine ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor,
    structure: { ...armor, head: 3 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: ['a', 'b', 'c'].map((mount) => ({
      id: `${id}-laser-${mount}`,
      name: 'Medium Laser',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: 5,
      heat: 3,
      minRange: 0,
      ammoPerTon: -1,
      destroyed: false,
    })),
    walkMP,
    runMP,
    jumpMP: 0,
  };
  const unit = {
    id,
    side,
    name,
    unitRef,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
  };
  return { adapted, unit };
}

/** What the player's device receives, one entry for each recorded event. */
function recordBattle(units: number, radius: number, hidden: boolean) {
  const row = hidden ? hiddenDeployRow(radius) : Math.min(radius - 1, 5);
  const lance = (side: GameSide) =>
    Array.from({ length: units / 2 }, (_, i) => mech(side, i, units / 2, row));
  const mine = lance(GameSide.Player);
  const theirs = lance(GameSide.Opponent);
  const recording = new GameEngine({
    seed: 7,
    grid: createGridFromTerrainPreset(radius, 'light_woods', 3),
    turnLimit: 3,
    sequencedTurns: true,
    ...(hidden && {
      hidden: { fogOfWar: true, fogDetail: 'exact', deployRow: row },
    }),
  }).runToCompletion(
    mine.map(({ adapted }) => adapted),
    theirs.map(({ adapted }) => adapted),
    [...mine, ...theirs].map(({ unit }) => unit),
    {},
    'phone-map',
  );
  // A match server never sends the counters a local recording keeps.
  const events = recording.events.map((event) => {
    const {
      aiDraws: _ai,
      diceDraws: _dice,
      localBatchSize: _batch,
      ...payload
    } = event.payload as unknown as Record<string, unknown>;
    return { ...event, payload } as unknown as IGameEvent;
  });
  const fold = new FogViewFold({
    gameId: 'phone-map',
    audience: GameSide.Player,
  });
  const received = events.map((event) => {
    if (!hidden) return event;
    const frame = fold.next(event);
    return (
      frame &&
      ({
        ...event,
        type: FOG_FRAME_TYPE,
        payload: frame,
      } as unknown as IGameEvent | null)
    );
  });
  // After each event: whose order the battle waits for.
  const waitsFor = events.map((_, index) => {
    const session = hydrateGameSessionFromEvents(
      'phone-map',
      events.slice(0, index + 1),
    );
    const { currentState } = session;
    if (currentState.phase !== GamePhase.Movement || currentState.turn < 2)
      return null;
    const id = projectActiveUnitId(session);
    return id ? currentState.units[id].side : null;
  });
  // The opponent is about to move, and the player's order follows.
  const after = waitsFor.findIndex(
    (side, i) =>
      side === GameSide.Player && waitsFor[i - 1] === GameSide.Opponent,
  );
  const before = waitsFor
    .slice(0, after)
    .findLastIndex((side) => side !== GameSide.Opponent);
  return {
    adapted: mine.map(({ adapted }) => adapted),
    before: received.slice(0, before + 2).filter((e) => e !== null),
    after: received.slice(0, after + 1).filter((e) => e !== null),
  };
}

/** The gaps between drawn frames of the last second that had movement. */
function useFrameTimes(): string {
  const [text, setText] = useState('Move the map');
  useEffect(() => {
    let last = 0;
    let gaps: number[] = [];
    let request = requestAnimationFrame(function next(now) {
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.reduce((sum, gap) => sum + gap, 0) > 1000) {
        const slow = gaps.filter((gap) => gap > 34).length;
        const longest = Math.max(...gaps);
        // Writing only after a slow second keeps the readout off the count.
        if (slow)
          setText(
            `${gaps.length} frames, ${slow} late, longest ${Math.round(longest)} ms`,
          );
        gaps = [];
      }
      request = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(request);
  }, []);
  return text;
}

function FrameTimes(): React.JSX.Element {
  return <output data-testid="phone-map-frames">{useFrameTimes()}</output>;
}

const nothing = () => {};

function Board({
  units,
  radius,
  hidden,
}: {
  readonly units: number;
  readonly radius: number;
  readonly hidden: boolean;
}): React.JSX.Element {
  const battle = useMemo(
    () => recordBattle(units, radius, hidden),
    [units, radius, hidden],
  );
  const [moved, setMoved] = useState(true);
  const received = moved ? battle.after : battle.before;
  const session = useMemo(() => buildMirrorSession(received), [received]);
  const send = useCallback(() => true, []);
  return (
    <main className="bg-surface-deep flex h-dvh flex-col">
      <header className="flex items-center gap-2 p-1 text-xs">
        <button
          type="button"
          data-testid="phone-map-opponent"
          className="min-h-11 rounded border px-2"
          onClick={() => setMoved((was) => !was)}
        >
          {moved ? 'Take Back Move' : 'Opponent Moves'}
        </button>
        <FrameTimes />
      </header>
      <div className="min-h-0 flex-1">
        <NetworkedGameSurface
          fitViewport
          playerAdapted={battle.adapted}
          mirrorSession={session}
          mirrorEvents={session?.events ?? []}
          seats={SEATS}
          playerId={PLAYER}
          hostPlayerId="pid_opponent"
          status="ready"
          pausedInfo={null}
          closedInfo={null}
          intentError={null}
          onClearIntentError={nothing}
          onSendGameIntent={send}
        />
      </div>
    </main>
  );
}

export default function PhoneMapPage(): React.JSX.Element {
  const { isReady, query } = useRouter();
  if (!isTestEnv) return <main className="p-8">Not Available</main>;
  if (!isReady) return <main className="p-8">Loading</main>;
  return (
    <Board
      units={Number(query.units ?? 8)}
      radius={Number(query.radius ?? 8)}
      hidden={query.hidden === '1'}
    />
  );
}
