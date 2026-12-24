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
  submitClassName: string;
  submitDisabled?: boolean;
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
  submitClassName,
  submitDisabled,
  isBusy,
  children,
}: ContactDialogProps): React.ReactElement {
  const formId = useId();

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
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={submitDisabled}
            isLoading={isBusy}
            className={submitClassName}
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
      subtitle="Connect with another MekStation user"
      onClose={handleClose}
      onSubmit={() => onSubmit(formData)}
      submitLabel="Add Contact"
      submitClassName="enabled:bg-cyan-600 enabled:hover:bg-cyan-500"
      submitDisabled={!formData.friendCode.trim() || isSubmitting}
      isBusy={isSubmitting}
    >
      <Input
        type="text"
        label="Friend Code *"
        description="Ask your contact for their friend code from their Profile settings"
        value={formData.friendCode}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, friendCode: e.target.value }))
        }
        placeholder="Enter friend code (e.g., MK-XXXX-XXXX-XXXX)"
        accent="cyan"
        required
      />
      <Input
        type="text"
        label="Nickname (optional)"
        value={formData.nickname}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, nickname: e.target.value }))
        }
        placeholder="Give this contact a nickname"
        accent="cyan"
      />
      <Textarea
        label="Notes (optional)"
        value={formData.notes}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, notes: e.target.value }))
        }
        placeholder="Add notes about this contact..."
        rows={3}
        accent="cyan"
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
      submitClassName="enabled:bg-violet-600 enabled:hover:bg-violet-500"
      isBusy={isSaving}
    >
      <Input
        type="text"
        label="Nickname"
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
        placeholder="Set a nickname"
        accent="violet"
      />
      <Textarea
        label="Notes"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Add notes about this contact..."
        rows={3}
        accent="violet"
      />
    </ContactDialog>
  );
}
