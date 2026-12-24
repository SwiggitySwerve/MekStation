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

import { Badge, Button } from '@/components/ui';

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
  readonly variant: 'amber' | 'slate' | 'emerald' | 'sky';
}

/** The badge wording and colour for a seat: AI, empty, ready or not ready. */
function getSeatStatus(seat: IMatchSeat, isAi: boolean): ISeatStatus {
  if (isAi) {
    return { label: `AI (${seat.aiProfile ?? 'basic'})`, variant: 'amber' };
  }
  if (!seat.occupant) {
    return { label: 'Empty', variant: 'slate' };
  }
  if (seat.ready) {
    return { label: 'Ready', variant: 'emerald' };
  }
  return { label: 'Not ready', variant: 'sky' };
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
      <summary className="border-border-theme bg-surface-raised text-text-theme-primary hover:border-border-theme-strong flex min-h-[44px] cursor-pointer list-none items-center justify-center rounded-lg border px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        Move To…
      </summary>
      <div className="mt-1 flex flex-col gap-1">
        {props.moveTargets.map((target) => (
          <Button
            key={target.slotId}
            size="sm"
            onClick={() => props.onMove(target)}
          >
            {target.side} Seat {target.seatNumber}
          </Button>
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
        <Button size="sm" onClick={props.onOccupy}>
          Sit here
        </Button>
      )}
      {props.canLeave && (
        <Button size="sm" variant="danger" onClick={props.onLeave}>
          Leave
        </Button>
      )}
      {props.canToggleReady && (
        <Button
          size="sm"
          variant={seat.ready ? 'secondary' : 'primary'}
          onClick={() => props.onToggleReady(!seat.ready)}
        >
          {seat.ready ? 'Unready' : 'Ready'}
        </Button>
      )}
      {props.canHostManage && !isAi && (
        <Button size="sm" onClick={props.onSetAi}>
          Set AI
        </Button>
      )}
      {props.canHostManage && isAi && (
        <Button size="sm" onClick={props.onSetHuman}>
          Set human
        </Button>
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
        <Badge variant={status.variant} size="sm">
          {status.label}
        </Badge>
        <SeatActions props={props} isAi={isAi} isEmpty={isEmpty} />
      </div>
    </div>
  );
}
