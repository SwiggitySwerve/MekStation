import { useId, useState } from 'react';

import type { MatchDraftSeat } from '@/lib/multiplayer/client/matchDraft';
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';
import type { IPilot } from '@/types/pilot';

import { Button, Dialog, Input, Select } from '@/components/ui';

const SKILL_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((skill) => ({
  value: String(skill),
  label: String(skill),
}));

/** "4/5": gunnery and piloting, as on a record sheet. */
export const pilotSkills = (gunnery: number, piloting: number): string =>
  `${gunnery}/${piloting}`;

/** The pilot of one seat: a saved pilot, or a typed name with two skills. */
export function SeatPilotDialog({
  seat,
  row,
  savedPilots,
  taken,
  pilotsError,
  onSave,
  onClose,
}: {
  /** "Alpha 1". */
  readonly seat: string;
  readonly row: Pick<IMatchRosterSeatRow, 'savedPilot' | 'typed'>;
  readonly savedPilots: readonly IPilot[];
  /** Ids of the pilots other seats have. */
  readonly taken: ReadonlySet<string>;
  readonly pilotsError: boolean;
  readonly onSave: (patch: MatchDraftSeat) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const formId = useId();
  const [pilotId, setPilotId] = useState(row.savedPilot?.id ?? '');
  const [name, setName] = useState(row.typed.pilotName);
  const [gunnery, setGunnery] = useState(row.typed.gunnery);
  const [piloting, setPiloting] = useState(row.typed.piloting);
  const saved = savedPilots.find((pilot) => pilot.id === pilotId);
  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={`${seat} Pilot`}
      className="mx-4 w-full max-w-sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary">
            Save Pilot
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            savedPilotId: saved?.id,
            // A blank name means the seat's own name again.
            pilotName: name.trim() || undefined,
            gunnery,
            piloting,
          });
        }}
      >
        {pilotsError && (
          <p className="text-text-theme-secondary text-sm">
            Saved pilots could not be loaded. You can type a pilot.
          </p>
        )}
        {savedPilots.length > 0 && (
          <Select
            label="Saved Pilot"
            variant="compact"
            value={saved?.id ?? ''}
            onChange={(e) => setPilotId(e.target.value)}
          >
            <option value="">Typed Pilot</option>
            {savedPilots.map((pilot) => (
              <option
                key={pilot.id}
                value={pilot.id}
                disabled={taken.has(pilot.id)}
              >
                {`${pilot.name} (${pilotSkills(pilot.skills.gunnery, pilot.skills.piloting)})${taken.has(pilot.id) ? ' (Seat Taken)' : ''}`}
              </option>
            ))}
          </Select>
        )}
        <Input
          label="Name"
          variant="compact"
          type="text"
          value={saved?.name ?? name}
          readOnly={saved !== undefined}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
        />
        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Gunnery"
            variant="compact"
            value={saved?.skills.gunnery ?? gunnery}
            disabled={saved !== undefined}
            onChange={(e) => setGunnery(Number(e.target.value))}
            options={SKILL_OPTIONS}
          />
          <Select
            label="Piloting"
            variant="compact"
            value={saved?.skills.piloting ?? piloting}
            disabled={saved !== undefined}
            onChange={(e) => setPiloting(Number(e.target.value))}
            options={SKILL_OPTIONS}
          />
        </div>
      </form>
    </Dialog>
  );
}
