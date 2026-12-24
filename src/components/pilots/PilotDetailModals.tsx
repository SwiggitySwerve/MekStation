/**
 * PilotDetailModals
 *
 * Modal components used on the Pilot Detail page:
 * - EditIdentityModal – form to edit pilot name / callsign / affiliation
 */

import { useEffect, useId, useState } from 'react';

import { Button, Dialog, Input } from '@/components/ui';
import { IPilot } from '@/types/pilot';

// =============================================================================
// EditIdentityModal
// =============================================================================

export interface EditIdentityModalProps {
  pilot: IPilot;
  isOpen: boolean;
  onSave: (updates: {
    name: string;
    callsign?: string;
    affiliation?: string;
  }) => void;
  onCancel: () => void;
  isSaving: boolean;
}

export function EditIdentityModal({
  pilot,
  isOpen,
  onSave,
  onCancel,
  isSaving,
}: EditIdentityModalProps): React.ReactElement | null {
  const [name, setName] = useState(pilot.name);
  const [callsign, setCallsign] = useState(pilot.callsign || '');
  const [affiliation, setAffiliation] = useState(pilot.affiliation || '');
  const formId = useId();
  const reasonId = useId();
  const hasName = !!name.trim();

  // Reset form when pilot changes
  useEffect(() => {
    setName(pilot.name);
    setCallsign(pilot.callsign || '');
    setAffiliation(pilot.affiliation || '');
  }, [pilot]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      onSave({
        name: name.trim(),
        callsign: callsign.trim() || undefined,
        affiliation: affiliation.trim() || undefined,
      });
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onCancel}
      preventClose={isSaving}
      title="Edit Pilot Identity"
      // No close button in the header: the Name field takes the first focus.
      hideCloseButton
      className="max-w-md"
      footer={
        <>
          {!hasName && (
            <p id={reasonId} className="text-text-theme-secondary text-xs">
              Enter a name to save.
            </p>
          )}
          <Button variant="ghost" onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            isLoading={isSaving}
            disabled={!hasName}
            aria-describedby={hasName ? undefined : reasonId}
          >
            Save Changes
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Name *"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Pilot name"
          required
          autoFocus
        />
        <Input
          label="Callsign"
          type="text"
          value={callsign}
          onChange={(e) => setCallsign(e.target.value)}
          placeholder="Optional callsign"
        />
        <Input
          label="Affiliation"
          type="text"
          value={affiliation}
          onChange={(e) => setAffiliation(e.target.value)}
          placeholder="Faction or house"
        />
      </form>
    </Dialog>
  );
}
