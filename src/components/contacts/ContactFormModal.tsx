/**
 * Contact Form Modals
 *
 * Add and Edit contact dialog components for the Contacts page.
 * Handles form state, validation, and submission for contact CRUD operations.
 */

import { useEffect, useId, useState } from 'react';

import { Button, Dialog, Input, Notice, Textarea } from '@/components/ui';

// =============================================================================
// Types
// =============================================================================

export interface ContactFormData {
  friendCode: string;
  nickname: string;
  notes: string;
}

export interface EditingContact {
  id: string;
  nickname: string;
  notes: string;
}

// =============================================================================
// Shared Frame
// =============================================================================

interface ContactDialogProps {
  isOpen: boolean;
  title: string;
  subtitle: string;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  submitLabel: string;
  /** Why the submit button is off; while there is one, it is off. */
  disabledReason?: string;
  isBusy: boolean;
  children: React.ReactNode;
}

/** The frame of both contact dialogs: the fields as a form, Cancel and submit. */
function ContactDialog({
  isOpen,
  title,
  subtitle,
  onClose,
  onSubmit,
  submitLabel,
  disabledReason,
  isBusy,
  children,
}: ContactDialogProps): React.ReactElement {
  const formId = useId();
  const reasonId = useId();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={
        <>
          {disabledReason && (
            <p
              id={reasonId}
              className="text-text-theme-secondary mr-auto min-w-0 text-xs"
            >
              {disabledReason}
            </p>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={Boolean(disabledReason)}
            aria-describedby={disabledReason ? reasonId : undefined}
            isLoading={isBusy}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {children}
      </form>
    </Dialog>
  );
}

// =============================================================================
// Add Contact Dialog
// =============================================================================

export interface AddContactDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ContactFormData) => Promise<void>;
  isSubmitting: boolean;
  error: string | null;
}

export function AddContactDialog({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting,
  error,
}: AddContactDialogProps): React.ReactElement {
  const [formData, setFormData] = useState<ContactFormData>({
    friendCode: '',
    nickname: '',
    notes: '',
  });

  const handleClose = () => {
    setFormData({ friendCode: '', nickname: '', notes: '' });
    onClose();
  };

  return (
    <ContactDialog
      isOpen={isOpen}
      title="Add Contact"
      subtitle="Kept on this computer"
      onClose={handleClose}
      onSubmit={() => onSubmit(formData)}
      submitLabel="Add Contact"
      disabledReason={
        formData.friendCode.trim() ? undefined : 'Enter a friend code.'
      }
      isBusy={isSubmitting}
    >
      <Input
        type="text"
        label="Friend Code"
        description="Your contact finds it in Settings, under Vault & Sharing."
        value={formData.friendCode}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, friendCode: e.target.value }))
        }
        placeholder="XXXX-XXXX-XXXX-XXXX"
        required
      />
      <Input
        type="text"
        label="Nickname (Optional)"
        value={formData.nickname}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, nickname: e.target.value }))
        }
        placeholder="Give this contact a nickname"
      />
      <Textarea
        label="Notes (Optional)"
        value={formData.notes}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, notes: e.target.value }))
        }
        placeholder="Add notes about this contact..."
        rows={3}
      />
      <Notice>{error}</Notice>
    </ContactDialog>
  );
}

// =============================================================================
// Edit Contact Dialog
// =============================================================================

export interface EditContactDialogProps {
  contact: EditingContact | null;
  onClose: () => void;
  onSave: (id: string, nickname: string, notes: string) => Promise<void>;
  isSaving: boolean;
}

export function EditContactDialog({
  contact,
  onClose,
  onSave,
  isSaving,
}: EditContactDialogProps): React.ReactElement {
  const [nickname, setNickname] = useState(contact?.nickname || '');
  const [notes, setNotes] = useState(contact?.notes || '');

  useEffect(() => {
    if (contact) {
      setNickname(contact.nickname);
      setNotes(contact.notes);
    }
  }, [contact]);

  return (
    <ContactDialog
      isOpen={contact !== null}
      title="Edit Contact"
      subtitle="Update nickname and notes"
      onClose={onClose}
      onSubmit={async () => {
        if (contact) await onSave(contact.id, nickname, notes);
      }}
      submitLabel="Save Changes"
      isBusy={isSaving}
    >
      <Input
        type="text"
        label="Nickname"
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
        placeholder="Set a nickname"
      />
      <Textarea
        label="Notes"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Add notes about this contact..."
        rows={3}
      />
    </ContactDialog>
  );
}
