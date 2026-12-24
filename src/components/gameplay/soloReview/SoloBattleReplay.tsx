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
import { UnitEndSign } from '@/components/ui/LogKind';
import { useSharedReplayPlayer } from '@/hooks/replay';
import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';

import { BattleLogRow } from '../battleLog/BattleLogRow';
import { replayLog } from '../battleLog/replayLogRows';
import { getPhaseDisplayName } from '../EventLogDisplay.helpers';
import { cellClass, panelClass, unitNames } from '../soloUnitDisplay';
import {
  NoValue,
  pilotColumn,
  ReviewTableViewport,
} from './SoloBattleReview.sections';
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
        Battle replay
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
        aria-label="Replay controls"
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        <Button
          size="sm"
          onClick={() => replay.jumpToIndex(0)}
          disabled={replay.isAtStart}
        >
          First event
        </Button>
        <Button
          size="sm"
          onClick={replay.stepBackward}
          disabled={replay.isAtStart}
        >
          Previous event
        </Button>
        <Button
          size="sm"
          onClick={replay.stepForward}
          disabled={replay.isAtEnd}
        >
          Next event
        </Button>
        <Button
          size="sm"
          onClick={() => replay.jumpToIndex(replay.totalEvents - 1)}
          disabled={replay.isAtEnd}
        >
          Last event
        </Button>
        <label
          htmlFor={turnId}
          className="text-text-theme-secondary ml-auto text-sm"
        >
          Jump to turn
        </label>
        <div className="w-36">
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
      <label
        htmlFor={sliderId}
        className="text-text-theme-secondary mt-3 block text-sm"
      >
        Event position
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
      <ReviewTableViewport label="Recorded unit state table">
        <table
          className="w-full text-sm"
          data-testid="solo-review-replay-state"
        >
          <caption className="text-text-theme-secondary mb-2 text-left text-xs">
            {`Recorded state after event ${replay.currentIndex + 1}`}
          </caption>
          <thead className="text-text-theme-secondary text-xs">
            <tr>
              <th scope="col" className={`${cellClass} text-left`}>
                Unit
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Side
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Hex
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Facing
              </th>
              <th scope="col" className={`${cellClass} text-right`}>
                Heat
              </th>
              <th scope="col" className={`${cellClass} text-right`}>
                Armor
              </th>
              <th scope="col" className={`${cellClass} text-right`}>
                Structure
              </th>
              <th scope="col" className={`${cellClass} text-right`}>
                {people.heading}
              </th>
              <th scope="col" className={`${cellClass} text-left`}>
                Status
              </th>
            </tr>
          </thead>
          <tbody className="text-text-theme-primary">
            {rows.map((row) => (
              <tr
                key={row.unitId}
                className="border-border-theme-subtle border-t"
                data-testid={`solo-review-replay-unit-${row.unitId}`}
              >
                <th scope="row" className={`${cellClass} text-left`}>
                  {row.name}
                </th>
                <td className={cellClass}>{sideLabel(row.side)}</td>
                <td className={cellClass}>{row.hex}</td>
                <td className={cellClass}>{row.facing}</td>
                <td className={`${cellClass} text-right`}>
                  {row.heat ?? <NoValue label="No heat scale" />}
                </td>
                <td className={`${cellClass} text-right`}>{row.armor}</td>
                <td className={`${cellClass} text-right`}>{row.structure}</td>
                <td className={`${cellClass} text-right`}>
                  {people.cell(row.pilotOrCrew)}
                </td>
                <td className={cellClass}>
                  <UnitEndSign
                    code={row.status.toLowerCase()}
                    word={row.status}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ReviewTableViewport>
    </>
  );
}
