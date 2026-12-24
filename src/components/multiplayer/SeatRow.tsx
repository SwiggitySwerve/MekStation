import type { ActionMenuItem } from '@/components/ui';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { ActionMenu, Badge, Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

export interface ISeatRowProps {
  readonly seat: IMatchSeat;
  /** The side has other seats, so the number tells them apart. */
  readonly numbered: boolean;
  /** The caller sits here. */
  readonly isOwn: boolean;
  /** The match host sits here. */
  readonly isHostSeat: boolean;
  /** The caller has no seat yet, so an empty one can be taken. */
  readonly canOccupy: boolean;
  /** The caller hosts the match. */
  readonly canHostManage: boolean;
  readonly onOccupy: () => void;
  readonly onLeave: () => void;
  readonly onToggleReady: (ready: boolean) => void;
  readonly onSetAi: () => void;
  readonly onSetHuman: () => void;
  /** Host only: the seats this player can be moved to. */
  readonly moveTargets: readonly IMatchSeat[];
  readonly onMove: (target: IMatchSeat) => void;
}

/**
 * Ready of the caller's own seat: one button that is on or off. While it is
 * off it is the next step, so it is the primary.
 */
function ReadyToggle({
  ready,
  onToggle,
}: {
  readonly ready: boolean;
  readonly onToggle: (ready: boolean) => void;
}): React.ReactElement {
  return (
    <Button
      variant={ready ? 'secondary' : 'primary'}
      aria-pressed={ready}
      title={ready ? 'Click if you are not ready after all' : undefined}
      onClick={() => onToggle(!ready)}
      className={ready ? 'border-emerald-500/60! text-emerald-400!' : ''}
      leftIcon={
        <AppIcon
          name={ready ? 'check-circle' : 'circle'}
          size="inline"
          aria-hidden="true"
        />
      }
    >
      Ready
    </Button>
  );
}

/** The state of a seat the caller does not sit in. */
function SeatState({
  seat,
}: {
  readonly seat: IMatchSeat;
}): React.ReactElement | null {
  if (seat.kind === 'ai' || !seat.occupant) return null;
  return seat.ready ? (
    <Badge variant="emerald" size="sm">
      Ready
    </Badge>
  ) : (
    <Badge variant="slate" size="sm">
      Not Ready
    </Badge>
  );
}

/** The host's rare actions on a taken seat, and the caller's way out of it. */
function rareActions(props: ISeatRowProps): ActionMenuItem[] {
  const { seat } = props;
  if (seat.kind === 'ai' || !seat.occupant) return [];
  return [
    ...props.moveTargets.map((target) => ({
      label: props.numbered
        ? `Move To ${target.side} Seat ${target.seatNumber}`
        : `Move To ${target.side}`,
      onSelect: () => props.onMove(target),
    })),
    ...(props.canHostManage
      ? [{ label: 'Replace With AI', onSelect: props.onSetAi }]
      : []),
    ...(props.isOwn && props.canHostManage
      ? [{ label: 'Leave Seat', onSelect: props.onLeave }]
      : []),
  ];
}

/**
 * One seat: who sits there on the left, then its state, its action and the
 * "more" menu, in this order in every seat.
 */
export function SeatRow(props: ISeatRowProps): React.ReactElement {
  const { seat } = props;
  const isAi = seat.kind === 'ai';
  const isEmpty = !isAi && !seat.occupant;
  const name = seat.occupant?.displayName ?? (isAi ? 'AI' : 'Empty');

  return (
    <div
      data-slot-id={seat.slotId}
      className="flex min-h-[60px] items-center justify-between gap-2 px-4 py-2"
    >
      <div className="min-w-0">
        <p
          className={`text-base font-medium [overflow-wrap:anywhere] ${isEmpty ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
        >
          {props.numbered && (
            <span className="text-text-theme-secondary mr-3 text-sm font-normal tabular-nums">
              {seat.seatNumber}
            </span>
          )}
          {name}
          {props.isHostSeat && (
            <span className="text-text-theme-secondary ml-2 inline-flex items-center gap-1 align-middle text-xs font-normal">
              <AppIcon name="star" size="inline" aria-hidden="true" />
              Host
            </span>
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {props.isOwn ? (
          <ReadyToggle ready={seat.ready} onToggle={props.onToggleReady} />
        ) : (
          <SeatState seat={seat} />
        )}
        {isEmpty && props.canOccupy && (
          <Button onClick={props.onOccupy}>Sit Here</Button>
        )}
        {isEmpty && props.canHostManage && (
          <Button onClick={props.onSetAi}>Set AI</Button>
        )}
        {isAi && props.canHostManage && (
          <Button onClick={props.onSetHuman}>Remove AI</Button>
        )}
        <ActionMenu
          label={`More Actions for ${name}`}
          items={rareActions(props)}
        />
      </div>
    </div>
  );
}
