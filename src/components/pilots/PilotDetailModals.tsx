/**
 * PilotDetailModals
 *
 * Modal components used on the Pilot Detail page:
 * - EditIdentityModal – form to edit pilot name / callsign / affiliation
 */

import { useEffect, useState } from 'react';

import { Button } from '@/components/ui';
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

  // Reset form when pilot changes
  useEffect(() => {
    setName(pilot.name);
    setCallsign(pilot.callsign || '');
    setAffiliation(pilot.affiliation || '');
  }, [pilot]);

  if (!isOpen) return null;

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="bg-surface-deep/80 absolute inset-0 backdrop-blur-sm"
        onClick={!isSaving ? onCancel : undefined}
      />

      {/* Modal */}
      <div className="bg-surface-base border-border-theme relative w-full max-w-md rounded-xl border p-6 shadow-2xl">
        <h3 className="text-text-theme-primary mb-4 text-xl font-bold">
          Edit Pilot Identity
        </h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="bg-surface-raised border-border-theme-subtle text-text-theme-primary placeholder-text-theme-muted focus:border-accent focus:ring-accent/30 w-full rounded-lg border px-4 py-2.5 focus:ring-1 focus:outline-none"
              placeholder="Pilot name"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Callsign
            </label>
            <input
              type="text"
              value={callsign}
              onChange={(e) => setCallsign(e.target.value)}
              className="bg-surface-raised border-border-theme-subtle text-text-theme-primary placeholder-text-theme-muted focus:border-accent focus:ring-accent/30 w-full rounded-lg border px-4 py-2.5 focus:ring-1 focus:outline-none"
              placeholder="Optional callsign"
            />
          </div>

          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Affiliation
            </label>
            <input
              type="text"
              value={affiliation}
              onChange={(e) => setAffiliation(e.target.value)}
              className="bg-surface-raised border-border-theme-subtle text-text-theme-primary placeholder-text-theme-muted focus:border-accent focus:ring-accent/30 w-full rounded-lg border px-4 py-2.5 focus:ring-1 focus:outline-none"
              placeholder="Faction or house"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-4">
            <Button
              type="button"
              variant="ghost"
              onClick={onCancel}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSaving}
              disabled={!name.trim()}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
