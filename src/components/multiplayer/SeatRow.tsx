import { useState } from 'react';

import type { ActionMenuItem } from '@/components/ui';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { ActionMenu, Button, ConfirmDialog } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { playerLabel } from '@/lib/multiplayer/playerLabel';

export interface ISeatRowProps {
  readonly seat: IMatchSeat;
  /** Names of the units this seat starts with; none when not told. */
  readonly units: readonly string[];
  /** The unit and pilot, for a seat the caller chooses them for. */
  readonly controls?: React.ReactNode;
  /** The side has other seats, so the number tells them apart. */
  readonly numbered: boolean;
  /** The caller sits here. */
  readonly isOwn: boolean;
  /** The player here lost the connection; the seat stays theirs. */
  readonly disconnected?: boolean;
  /** The match host sits here. */
  readonly isHostSeat: boolean;
  /** The caller may bring one more unit here, so an open seat can be taken. */
  readonly canOccupy: boolean;
  /** The caller hosts the match. */
  readonly canHostManage: boolean;
  readonly onOccupy: () => void;
  readonly onSetAi: () => void;
  readonly onSetHuman: () => void;
  /** Host only: opens the seat of a player who lost the connection. */
  readonly onFree: () => void;
  /** Host only: the seats this player can be moved to. */
  readonly moveTargets: readonly IMatchSeat[];
  readonly onMove: (target: IMatchSeat) => void;
  /** The caller holds other seats too and may give up this one. */
  readonly onLeave?: () => void;
}

/** What the caller may change of a taken seat; an open one shows its action. */
function seatChanges(
  props: ISeatRowProps,
  onReplace: () => void,
): ActionMenuItem[] {
  const leave = props.onLeave
    ? [{ label: 'Leave This Seat', onSelect: props.onLeave }]
    : [];
  if (!props.canHostManage) return leave;
  if (props.seat.kind === 'ai')
    return [{ label: 'Remove AI', onSelect: props.onSetHuman }];
  if (!props.seat.occupant) return [];
  return [
    ...leave,
    ...props.moveTargets.map((target) => ({
      label: props.numbered
        ? `Move To ${target.side} Seat ${target.seatNumber}`
        : `Move To ${target.side}`,
      onSelect: () => props.onMove(target),
    })),
    { label: 'Replace With AI', onSelect: onReplace, danger: true },
  ];
}

/**
 * One seat: who sits there on the left, whether they are ready and the way to
 * change the seat on the right. Every seat has this shape, for every reader.
 */
export function SeatRow(props: ISeatRowProps): React.ReactElement {
  const { seat } = props;
  const [replacing, setReplacing] = useState(false);
  const isAi = seat.kind === 'ai';
  const isOpen = !isAi && !seat.occupant;
  const place = props.numbered
    ? `${seat.side} Seat ${seat.seatNumber}`
    : `${seat.side} Seat`;
  const [readiness, icon, tone]: [string, AppIconName, string] =
    props.disconnected
      ? ['Disconnected', 'warning', 'text-amber-400']
      : seat.ready
        ? ['Ready', 'check-circle', 'text-emerald-400']
        : ['Not Ready', 'circle', 'text-text-theme-secondary'];
  const signs = [props.isHostSeat && 'Host', props.isOwn && 'You'].filter(
    Boolean,
  );

  return (
    <li
      data-slot-id={seat.slotId}
      className="flex min-h-[60px] flex-wrap items-center justify-between gap-2 px-4 py-2"
    >
      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        {props.numbered && (
          <span className="text-text-theme-secondary text-sm tabular-nums">
            {seat.seatNumber}
          </span>
        )}
        <div className="min-w-0">
          <p
            className={`flex min-w-0 flex-wrap items-baseline gap-x-2 text-base font-medium ${isOpen ? 'text-text-theme-secondary' : 'text-text-theme-primary'}`}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {seat.occupant
                ? playerLabel(seat.occupant)
                : isAi
                  ? 'AI'
                  : 'Open Seat'}
            </span>
            {signs.length > 0 && (
              <span
                className={
                  props.isOwn
                    ? 'text-base font-semibold whitespace-nowrap'
                    : 'text-text-theme-secondary text-sm font-normal whitespace-nowrap'
                }
              >
                {props.isHostSeat && (
                  <AppIcon
                    name="star"
                    size="inline"
                    aria-hidden="true"
                    className="mr-1 inline align-[-0.125em]"
                  />
                )}
                {signs.join(' · ')}
              </span>
            )}
          </p>
          {props.units.length > 0 && (
            <p className="text-text-theme-secondary text-sm">
              {props.units.join(', ')}
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!isOpen && (
          <span className={`inline-flex items-center gap-1.5 text-sm ${tone}`}>
            <AppIcon name={icon} size="inline" aria-hidden="true" />
            {readiness}
          </span>
        )}
        {isOpen && props.canOccupy && (
          <Button onClick={props.onOccupy} aria-label={`Take Seat: ${place}`}>
            Take Seat
          </Button>
        )}
        {isOpen && props.canHostManage && (
          <Button onClick={props.onSetAi} aria-label={`Set AI: ${place}`}>
            Set AI
          </Button>
        )}
        {props.disconnected && props.canHostManage && (
          <Button onClick={props.onFree} aria-label={`Free ${place}`}>
            Free Seat
          </Button>
        )}
        <ActionMenu
          label={`Manage ${place}`}
          items={seatChanges(props, () => setReplacing(true))}
        />
      </div>
      {props.controls}
      {seat.occupant && (
        <ConfirmDialog
          isOpen={replacing}
          title={`Replace ${playerLabel(seat.occupant)} With AI?`}
          confirmLabel="Replace With AI"
          onConfirm={() => {
            setReplacing(false);
            props.onSetAi();
          }}
          onCancel={() => setReplacing(false)}
        >
          {props.isOwn ? 'You lose' : `${playerLabel(seat.occupant)} loses`} the
          seat to the computer.
        </ConfirmDialog>
      )}
    </li>
  );
}
