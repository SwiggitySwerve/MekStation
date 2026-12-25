/**
 * Read-only, event-by-event replay of a finished solo battle. The state at
 * the cursor is the shared replay fold of the recorded events up to and
 * including it; no decision, roll or rule is run again. The player's
 * seedless copy starts instead from the server's fold of the seeded opening,
 * once soloReplaySource has checked it against this session.
 */
import { useId, useMemo, type ReactElement } from 'react';

import type { IGameSession, IGameState } from '@/types/gameplay';

import { Button, Notice, Select } from '@/components/ui';
import { DataTable, type DataColumn } from '@/components/ui/DataTable';
import { UnitEndSign } from '@/components/ui/LogKind';
import { useSharedReplayPlayer } from '@/hooks/replay';
import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';

import { BattleLogRow } from '../battleLog/BattleLogRow';
import { replayLog } from '../battleLog/replayLogRows';
import { getPhaseDisplayName } from '../EventLogDisplay.helpers';
import { panelClass, unitNames } from '../soloUnitDisplay';
import { NoValue, pilotColumn } from './SoloBattleReview.sections';
import { reviewUnitRows, sideLabel } from './soloReviewModel';

export interface ISoloBattleReplayProps {
  readonly session: IGameSession;
  /** The server's fold of the seeded opening, for the seedless copy. */
  readonly openingState?: IGameState;
}

/** The fold is sequential, so a log that folds whole folds at every
 * prefix. A log that does not fold is reported, never patched. */
export function SoloBattleReplay({
  session,
  openingState,
}: ISoloBattleReplayProps): ReactElement {
  const headingId = useId();
  const source = useMemo(
    () => soloReplaySource(session, openingState),
    [session, openingState],
  );
  return (
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid="solo-review-replay"
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        Battle Replay
      </h2>
      <p className="text-text-theme-muted mt-1 text-xs">
        Read-only. Each step shows the state recorded after that event.
      </p>
      {session.events.length === 0 ? (
        <p className="text-text-theme-secondary mt-3 text-sm">
          No events were recorded for this battle.
        </p>
      ) : source.kind !== 'unavailable' ? (
        <ReplayCursor
          session={session}
          openingState={
            source.kind === 'verified-opening' ? source.openingState : undefined
          }
        />
      ) : (
        <Notice className="mt-3">
          This replay cannot be rebuilt from the recorded events. Nothing was
          assumed in their place.
        </Notice>
      )}
    </section>
  );
}

function ReplayCursor({
  session,
  openingState,
}: ISoloBattleReplayProps): ReactElement {
  const sliderId = useId();
  const turnId = useId();
  const replay = useSharedReplayPlayer({
    gameId: session.id,
    events: session.events,
    verifiedOpeningState: openingState,
  });
  const actorNames = useMemo(() => unitNames(session), [session]);
  const logRows = useMemo(
    () => replayLog(session.events, actorNames).flatMap(({ rows }) => rows),
    [session.events, actorNames],
  );
  const turns = useMemo(
    () => [...new Set(session.events.map((event) => event.turn))],
    [session.events],
  );
  const rows = reviewUnitRows(replay.currentState, session.units);
  const people = pilotColumn(rows.map((row) => row.pilotOrCrew));
  const columns: readonly DataColumn<(typeof rows)[number]>[] = [
    { key: 'unit', header: 'Unit', cell: (row) => row.name, rowHeader: true },
    { key: 'side', header: 'Side', cell: (row) => sideLabel(row.side) },
    { key: 'hex', header: 'Hex', cell: (row) => row.hex },
    { key: 'facing', header: 'Facing', cell: (row) => row.facing },
    {
      key: 'heat',
      header: 'Heat',
      cell: (row) => row.heat ?? <NoValue label="No Heat Scale" />,
      numeric: true,
    },
    { key: 'armor', header: 'Armor', cell: (row) => row.armor, numeric: true },
    {
      key: 'structure',
      header: 'Structure',
      cell: (row) => row.structure,
      numeric: true,
    },
    {
      key: 'people',
      header: people.heading,
      cell: (row) => people.cell(row.pilotOrCrew),
      numeric: true,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <UnitEndSign code={row.status.toLowerCase()} word={row.status} />
      ),
    },
  ];
  const event = replay.currentEvent;
  const position = `Event ${replay.currentIndex + 1} of ${replay.totalEvents}`;
  // The log row that tells this event.
  const logRow = logRows.find(
    ({ first, last }) =>
      first <= replay.currentIndex && replay.currentIndex <= last,
  );
  const context = event
    ? `Turn ${event.turn}, ${getPhaseDisplayName(event.phase)}`
    : '';

  return (
    <>
      <div
        role="group"
        aria-label="Replay Controls"
        className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
      >
        <Button
          size="sm"
          onClick={() => replay.jumpToIndex(0)}
          disabled={replay.isAtStart}
        >
          First Event
        </Button>
        <Button
          size="sm"
          onClick={replay.stepBackward}
          disabled={replay.isAtStart}
        >
          Previous Event
        </Button>
        <Button
          size="sm"
          onClick={replay.stepForward}
          disabled={replay.isAtEnd}
        >
          Next Event
        </Button>
        <Button
          size="sm"
          onClick={() => replay.jumpToIndex(replay.totalEvents - 1)}
          disabled={replay.isAtEnd}
        >
          Last Event
        </Button>
        <div className="col-span-2 flex items-center gap-2 sm:ml-auto">
          <label
            htmlFor={turnId}
            className="text-text-theme-secondary shrink-0 text-sm"
          >
            Jump to Turn
          </label>
          <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
            <Select
              id={turnId}
              value={event?.turn ?? turns[0]}
              onChange={(change) =>
                replay.jumpToTurn(Number(change.target.value))
              }
              options={turns.map((turn) => ({
                value: String(turn),
                label: `Turn ${turn}`,
              }))}
            />
          </div>
        </div>
      </div>
      <label
        htmlFor={sliderId}
        className="text-text-theme-secondary mt-3 block text-sm"
      >
        Event Position
      </label>
      <input
        id={sliderId}
        type="range"
        min={0}
        max={replay.totalEvents - 1}
        step={1}
        value={replay.currentIndex}
        aria-valuetext={position}
        onChange={(change) => replay.jumpToIndex(Number(change.target.value))}
        className="accent-accent focus-visible:ring-text-theme-primary min-h-[44px] w-full focus-visible:ring-2 focus-visible:outline-none"
      />
      <div
        aria-live="polite"
        aria-atomic="true"
        className="border-border-theme-subtle bg-surface-raised/40 mt-2 rounded-lg border p-3"
        data-testid="solo-review-event-cursor"
      >
        <p className="text-text-theme-primary text-sm font-medium">
          {position}
        </p>
        <p className="text-text-theme-muted text-xs">{context}</p>
        {logRow && <BattleLogRow row={logRow} showRoll />}
      </div>
      <p className="text-text-theme-secondary my-2 text-xs">
        {`Recorded state after event ${replay.currentIndex + 1}`}
      </p>
      <DataTable
        label="Recorded Unit State"
        blocks
        columns={columns}
        rows={rows}
        rowKey={(row) => row.unitId}
        rowProps={(row) => ({
          'data-testid': `solo-review-replay-unit-${row.unitId}`,
        })}
      />
    </>
  );
}
