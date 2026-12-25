import { useEffect, useId, useState } from 'react';

import { Button, Dialog, Input, Textarea } from '@/components/ui';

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
    // Opening and closing both put the saved values back in the fields.
  }, [currentAffiliation, currentDescription, currentName, isOpen]);
  const formId = useId();
  const reasonId = useId();
  const hasName = !!name.trim();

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

  // No close button, so the dialog opens with the name field focused.
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onCancel}
      title="Edit Force Details"
      preventClose={isSaving}
      hideCloseButton
      footer={
        <>
          {!hasName && (
            <p id={reasonId} className="text-text-theme-secondary text-xs">
              Enter a name to save.
            </p>
          )}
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
          onChange={(event) => setName(event.target.value)}
          placeholder="Force name"
          required
        />
        <Input
          label="Affiliation"
          type="text"
          value={affiliation}
          onChange={(event) => setAffiliation(event.target.value)}
          placeholder="Faction or house"
        />
        <Textarea
          label="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Optional notes..."
          rows={3}
        />
      </form>
    </Dialog>
  );
}
