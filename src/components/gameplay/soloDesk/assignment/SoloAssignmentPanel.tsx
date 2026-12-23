/**
 * Compact control to seat a reserve pilot, or the survivor of a
 * destroyed unit, in a roster unit. The replaced pilot stays on the roster. The caller sends the proposal and
 * reloads the desk on any refusal.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import {
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { Button, Select } from '@/components/ui';

import { buildAssignmentView } from './soloAssignmentModel';

export interface ISoloAssignmentPanelProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onAssign: (unitId: string, pilotId: string) => void;
}

export function SoloAssignmentPanel({
  desk,
  busy,
  onAssign,
}: ISoloAssignmentPanelProps): ReactElement {
  const headingId = useId();
  const noteId = useId();
  const view = useMemo(() => buildAssignmentView(desk), [desk]);
  const [unitChoice, setUnitChoice] = useState('');
  const [pilotChoice, setPilotChoice] = useState('');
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
  return (
    <section
      aria-labelledby={headingId}
      className="border-border-theme bg-surface-base space-y-3 rounded-xl border p-4 shadow-sm"
      data-testid="solo-assignment-panel"
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        Pilot Assignment
      </h2>
      <form
        aria-describedby={noteId}
        className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={submit}
      >
        <Select
          label="Unit"
          value={unitId}
          disabled={locked}
          onChange={(event) => setUnitChoice(event.target.value)}
          options={[...view.units]}
          placeholder="Choose a unit"
        />
        <Select
          label="Available Pilot"
          value={pilotId}
          disabled={locked}
          onChange={(event) => setPilotChoice(event.target.value)}
          options={[...view.pilots]}
          placeholder="Choose an available pilot"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={locked || !unitId || !pilotId}
          isLoading={busy}
        >
          Assign Pilot
        </Button>
      </form>
      <p
        id={noteId}
        className="text-text-theme-secondary text-xs"
        role={view.blocked ? 'status' : undefined}
      >
        {view.blocked ?? 'The replaced pilot stays on the roster as a reserve.'}
      </p>
    </section>
  );
}
