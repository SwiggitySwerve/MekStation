import { useEffect, useState } from 'react';

import { Button, Input } from '@/components/ui';

interface EditNameModalProps {
  currentName: string;
  currentDescription?: string;
  currentAffiliation?: string;
  isOpen: boolean;
  isSaving: boolean;
  onSave: (updates: {
    name: string;
    description?: string;
    affiliation?: string;
  }) => void;
  onCancel: () => void;
}

export function EditNameModal({
  currentName,
  currentDescription,
  currentAffiliation,
  isOpen,
  isSaving,
  onSave,
  onCancel,
}: EditNameModalProps): React.ReactElement | null {
  const [name, setName] = useState(currentName);
  const [description, setDescription] = useState(currentDescription || '');
  const [affiliation, setAffiliation] = useState(currentAffiliation || '');

  useEffect(() => {
    setName(currentName);
    setDescription(currentDescription || '');
    setAffiliation(currentAffiliation || '');
  }, [currentAffiliation, currentDescription, currentName]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (name.trim()) {
      onSave({
        name: name.trim(),
        description: description.trim() || undefined,
        affiliation: affiliation.trim() || undefined,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={!isSaving ? onCancel : undefined}
      />
      <div className="bg-surface-base border-border-theme relative w-full max-w-md rounded-xl border p-6 shadow-2xl">
        <h3 className="text-text-theme-primary mb-4 text-xl font-bold">
          Edit Force Details
        </h3>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Name *
            </label>
            <Input
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Force name"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Affiliation
            </label>
            <Input
              type="text"
              value={affiliation}
              onChange={(event) => setAffiliation(event.target.value)}
              placeholder="Faction or house"
            />
          </div>

          <div>
            <label className="text-text-theme-secondary mb-1.5 block text-sm font-medium">
              Description
            </label>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional notes..."
              rows={3}
              className="bg-surface-raised border-border-theme-subtle text-text-theme-primary placeholder-text-theme-muted focus:border-accent focus:ring-accent/30 w-full resize-none rounded-lg border px-4 py-2.5 focus:ring-1 focus:outline-none"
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
