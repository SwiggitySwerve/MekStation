import React from 'react';

import { Button } from '@/components/ui';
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
          <Button
            variant="ghost"
            size="sm"
            onClick={onEdit}
            disabled={isProcessing}
            title="Edit nickname & notes"
          >
            <AppIcon name="edit" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleTrust}
            disabled={isProcessing}
            title={isTrusted ? 'Remove trust' : 'Mark as trusted'}
            className={isTrusted ? 'text-emerald-400' : 'text-text-theme-muted'}
          >
            {isTrusted ? (
              <AppIcon name="shield-check" />
            ) : (
              <AppIcon name="shield-alert" />
            )}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={isProcessing}
            title="Delete contact"
            className="text-red-400/70 hover:text-red-400"
          >
            <AppIcon name="trash" />
          </Button>
        </>
      )}
    </div>
  );
}
