/**
 * SeatRow — single seat row in the lobby grid.
 *
 * Pure presentational component. Renders one `IMatchSeat` with a
 * compact label, an occupant pill, an AI badge when relevant, and a
 * column of action buttons. Action availability is computed by the
 * parent (`LobbyPanel`) and threaded through props so this component
 * never has to know about host-vs-self vs joiner authorization.
 *
 * Wave 5 of Phase 4 (capstone integration).
 */

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

// =============================================================================
// Props
// =============================================================================

export interface ISeatRowProps {
  readonly seat: IMatchSeat;
  /** Show the "occupy" button when the seat is empty + caller can sit. */
  readonly canOccupy: boolean;
  /** Show "leave" when the caller is the current occupant. */
  readonly canLeave: boolean;
  /** Show ready toggle (caller is the occupant). */
  readonly canToggleReady: boolean;
  /** Host-only: show "set AI" / "set human" buttons. */
  readonly canHostManage: boolean;
  readonly onOccupy: () => void;
  readonly onLeave: () => void;
  readonly onToggleReady: (ready: boolean) => void;
  readonly onSetAi: () => void;
  readonly onSetHuman: () => void;
  /** Host-only: the seats this player can be moved to. */
  readonly moveTargets: readonly IMatchSeat[];
  readonly onMove: (target: IMatchSeat) => void;
}

interface ISeatStatus {
  readonly label: string;
  readonly badgeClassName: string;
}

function getSeatStatus(seat: IMatchSeat, isAi: boolean): ISeatStatus {
  if (isAi) {
    return {
      label: `AI (${seat.aiProfile ?? 'basic'})`,
      badgeClassName: 'bg-amber-700 text-amber-100',
    };
  }

  if (!seat.occupant) {
    return {
      label: 'Empty',
      badgeClassName: 'bg-surface-raised text-text-theme-secondary',
    };
  }

  if (seat.ready) {
    return {
      label: 'Ready',
      badgeClassName: 'bg-emerald-700 text-emerald-100',
    };
  }

  return {
    label: 'Not ready',
    badgeClassName: 'bg-sky-700 text-sky-100',
  };
}

function SeatStatusBadge({
  status,
}: {
  readonly status: ISeatStatus;
}): React.ReactElement {
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-medium ${status.badgeClassName}`}
    >
      {status.label}
    </span>
  );
}

/**
 * The host's "Move To…" menu: a disclosure of seat buttons, so nothing
 * moves until one is activated. Renders nothing without a target seat.
 */
function MoveMenu({
  props,
}: {
  readonly props: ISeatRowProps;
}): React.ReactElement | null {
  if (props.moveTargets.length === 0) return null;
  return (
    <details aria-label={`Move ${props.seat.occupant?.displayName}`}>
      <summary className="cursor-pointer list-none rounded bg-sky-700 px-2 py-1 text-xs font-medium text-white hover:bg-sky-600 [&::-webkit-details-marker]:hidden">
        Move To…
      </summary>
      <div className="mt-1 flex flex-col gap-1">
        {props.moveTargets.map((target) => (
          <button
            key={target.slotId}
            type="button"
            className="border-border-theme bg-surface-raised text-text-theme-primary rounded border px-2 py-1 text-xs font-medium hover:border-sky-500"
            onClick={() => props.onMove(target)}
          >
            {target.side} Seat {target.seatNumber}
          </button>
        ))}
      </div>
    </details>
  );
}

function SeatActions({
  props,
  isAi,
  isEmpty,
}: {
  readonly props: ISeatRowProps;
  readonly isAi: boolean;
  readonly isEmpty: boolean;
}): React.ReactElement {
  const { seat } = props;

  return (
    <div className="flex flex-wrap items-start justify-end gap-1">
      {props.canOccupy && isEmpty && (
        <button
          type="button"
          className="rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-500"
          onClick={props.onOccupy}
        >
          Sit here
        </button>
      )}
      {props.canLeave && (
        <button
          type="button"
          className="rounded bg-rose-700 px-2 py-1 text-xs font-medium text-white hover:bg-rose-600"
          onClick={props.onLeave}
        >
          Leave
        </button>
      )}
      {props.canToggleReady && (
        <button
          type="button"
          className={`rounded px-2 py-1 text-xs font-medium text-white ${
            seat.ready
              ? 'bg-amber-700 hover:bg-amber-600'
              : 'bg-emerald-600 hover:bg-emerald-500'
          }`}
          onClick={() => props.onToggleReady(!seat.ready)}
        >
          {seat.ready ? 'Unready' : 'Ready'}
        </button>
      )}
      {props.canHostManage && !isAi && (
        <button
          type="button"
          className="rounded bg-amber-700 px-2 py-1 text-xs font-medium text-white hover:bg-amber-600"
          onClick={props.onSetAi}
        >
          Set AI
        </button>
      )}
      {props.canHostManage && isAi && (
        <button
          type="button"
          className="bg-surface-raised hover:bg-surface-raised rounded px-2 py-1 text-xs font-medium text-white"
          onClick={props.onSetHuman}
        >
          Set human
        </button>
      )}
      <MoveMenu props={props} />
    </div>
  );
}

// =============================================================================
// Component
// =============================================================================

/**
 * Render one lobby seat row. Layout: side+seat label on the left,
 * occupant info in the middle, action buttons on the right. The buttons
 * wrap on a narrow screen; only "Move To…" opens a list of seats.
 */
export function SeatRow(props: ISeatRowProps): React.ReactElement {
  const { seat } = props;
  const isAi = seat.kind === 'ai';
  const isEmpty = !isAi && !seat.occupant;
  const status = getSeatStatus(seat, isAi);

  return (
    <div
      data-slot-id={seat.slotId}
      className="border-border-theme bg-surface-base/50 flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2"
    >
      <div className="flex flex-col">
        <span className="text-text-theme-secondary text-xs tracking-wide uppercase">
          {seat.side} #{seat.seatNumber}
        </span>
        <span className="text-text-theme-primary text-sm font-medium">
          {seat.occupant?.displayName ?? (isAi ? 'AI bot' : '—')}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SeatStatusBadge status={status} />
        <SeatActions props={props} isAi={isAi} isEmpty={isEmpty} />
      </div>
    </div>
  );
}
