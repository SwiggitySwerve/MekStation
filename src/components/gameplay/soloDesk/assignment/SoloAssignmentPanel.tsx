/**
 * Compact control to seat a reserve pilot, or the survivor of a
 * destroyed unit, in a roster unit, to take one of a unit's crew out
 * and to let the crew swap seats.
 * Whoever leaves a seat stays on the roster. The caller sends the proposal
 * and reloads the desk on any refusal.
 */
import {
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { Button, Select } from '@/components/ui';
import { EMPTY_SEAT } from '@/lib/campaign/personnel/vehicleCrew';

import { buildAssignmentView } from './soloAssignmentModel';

export interface ISoloAssignmentPanelProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onAssign: (unitId: string, pilotId: string) => void;
  readonly onUnassign: (pilotId: string) => void;
  /** The whole crew in its new seats. */
  readonly onReseat: (unitId: string, crew: string[]) => void;
}

export function SoloAssignmentPanel({
  desk,
  busy,
  onAssign,
  onUnassign,
  onReseat,
}: ISoloAssignmentPanelProps): ReactElement {
  const noteId = useId();
  const [unitChoice, setUnitChoice] = useState('');
  const [pilotChoice, setPilotChoice] = useState('');
  const view = useMemo(
    () => buildAssignmentView(desk, unitChoice),
    [desk, unitChoice],
  );
  // A reloaded desk can remove a choice; never send one it no longer offers.
  const unitId = view.units.some((u) => u.value === unitChoice)
    ? unitChoice
    : '';
  const pilotId = view.pilots.some((p) => p.value === pilotChoice)
    ? pilotChoice
    : '';
  const locked = busy || view.blocked !== null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (locked || !unitId || !pilotId) return;
    onAssign(unitId, pilotId);
  };
  // Nothing can be chosen while blocked, so only the reason is shown.
  if (view.blocked)
    return (
      <CampaignPanel
        title="Pilot Assignment"
        data-testid="solo-assignment-panel"
      >
        <p role="status" className="text-text-theme-secondary text-sm">
          {view.blocked}
        </p>
      </CampaignPanel>
    );
  const incomplete = !unitId || !pilotId;
  const full = view.seat === 'full';
  let missing = '';
  if (!unitId) missing = 'Choose a unit and a pilot. ';
  else if (!pilotId)
    missing = view.seats ? 'Choose a person. ' : 'Choose a pilot. ';
  return (
    <CampaignPanel title="Pilot Assignment" data-testid="solo-assignment-panel">
      <form
        aria-describedby={noteId}
        className="mb-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={submit}
      >
        <Select
          label="Unit"
          value={unitId}
          disabled={busy}
          onChange={(event) => setUnitChoice(event.target.value)}
          options={[...view.units]}
          placeholder="Choose a unit"
        />
        {!full && (
          <>
            <Select
              label={view.seats ? 'Available Person' : 'Available Pilot'}
              value={pilotId}
              disabled={busy}
              onChange={(event) => setPilotChoice(event.target.value)}
              options={[...view.pilots]}
              placeholder={
                view.pilots.length > 0
                  ? view.seats
                    ? 'Choose a person'
                    : 'Choose an available pilot'
                  : 'Nobody of this trade is free'
              }
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={busy || incomplete}
              aria-describedby={incomplete ? noteId : undefined}
              isLoading={busy}
            >
              {view.seats ? 'Assign' : 'Assign Pilot'}
            </Button>
          </>
        )}
      </form>
      <p id={noteId} className="text-text-theme-secondary text-xs">
        {full
          ? 'Every seat is taken. Unassign someone to make room.'
          : `${missing}${
              view.seat === 'join'
                ? 'The new person joins the crew.'
                : 'The replaced pilot stays on the roster as a reserve.'
            }`}
      </p>
      {view.aboard.length > 0 && (
        <>
          <p className="text-text-theme-primary mt-3 mb-2 text-sm font-semibold">
            Aboard: {view.seats}
          </p>
          <ul className="space-y-2">
            {view.aboard.map(({ value, label, seat, swap }) => (
              <CampaignRow
                key={value}
                inline
                title={label}
                facts={seat && <span>{seat}</span>}
                actions={
                  view.aboard.length > 1 && (
                    <>
                      {swap && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          aria-label={`Swap ${label} to ${swap.seat}`}
                          onClick={() => onReseat(unitId, swap.crew)}
                        >
                          Swap to {swap.seat}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Unassign ${label}`}
                        onClick={() => onUnassign(value)}
                      >
                        Unassign
                      </Button>
                    </>
                  )
                }
              />
            ))}
            {view.emptySeats.map((seat) => (
              <CampaignRow
                key={seat}
                inline
                title={seat}
                facts={<span>{EMPTY_SEAT}</span>}
              />
            ))}
          </ul>
        </>
      )}
      {view.otherTrades && (
        <p className="text-text-theme-secondary mt-1 text-xs">
          {view.otherTrades}
        </p>
      )}
    </CampaignPanel>
  );
}
