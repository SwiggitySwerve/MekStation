import React from 'react';

import { Button, IconButton } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

export interface ContactDeleteConfirmProps {
  isProcessing: boolean;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

function ContactDeleteConfirm({
  isProcessing,
  onConfirmDelete,
  onCancelDelete,
}: ContactDeleteConfirmProps): React.ReactElement {
  return (
    <>
      <span className="text-text-theme-muted mr-2 text-sm">
        Delete this contact?
      </span>
      <Button
        variant="danger-confirm"
        size="sm"
        onClick={onConfirmDelete}
        disabled={isProcessing}
        isLoading={isProcessing}
      >
        <AppIcon name="check" />
        Confirm
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onCancelDelete}
        disabled={isProcessing}
      >
        Cancel
      </Button>
    </>
  );
}

export interface ContactCardActionsProps {
  isTrusted: boolean;
  isProcessing: boolean;
  showDeleteConfirm: boolean;
  onEdit: () => void;
  onToggleTrust: () => void;
  onDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

export function ContactCardActions({
  isTrusted,
  isProcessing,
  showDeleteConfirm,
  onEdit,
  onToggleTrust,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
}: ContactCardActionsProps): React.ReactElement {
  return (
    <div className="border-border-theme-subtle/50 mt-4 flex items-center justify-end gap-2 border-t pt-4">
      {showDeleteConfirm ? (
        <ContactDeleteConfirm
          isProcessing={isProcessing}
          onConfirmDelete={onConfirmDelete}
          onCancelDelete={onCancelDelete}
        />
      ) : (
        <>
          <IconButton
            icon="edit"
            label="Edit nickname & notes"
            onClick={onEdit}
            disabled={isProcessing}
          />

          <IconButton
            icon={isTrusted ? 'shield-check' : 'shield-alert'}
            label={isTrusted ? 'Remove trust' : 'Mark as trusted'}
            onClick={onToggleTrust}
            disabled={isProcessing}
            className={isTrusted ? 'enabled:text-emerald-400' : ''}
          />

          <IconButton
            icon="trash"
            label="Delete contact"
            onClick={onDelete}
            disabled={isProcessing}
            className="enabled:text-red-400/70 enabled:hover:text-red-400"
          />
        </>
      )}
    </div>
  );
}
