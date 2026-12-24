import { useState } from 'react';

import type { IContact } from '@/types/vault';

import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

function getAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function getAvatarColor(id: string): string {
  const colors = [
    'bg-gradient-to-br from-cyan-600 to-cyan-800',
    'bg-gradient-to-br from-violet-600 to-violet-800',
    'bg-gradient-to-br from-emerald-600 to-emerald-800',
    'bg-gradient-to-br from-amber-600 to-amber-800',
    'bg-gradient-to-br from-rose-600 to-rose-800',
    'bg-gradient-to-br from-sky-600 to-sky-800',
    'bg-gradient-to-br from-fuchsia-600 to-fuchsia-800',
    'bg-gradient-to-br from-teal-600 to-teal-800',
  ];
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash << 5) - hash + id.charCodeAt(i);
    hash |= 0;
  }
  return colors[Math.abs(hash) % colors.length];
}

interface ContactCardProps {
  contact: IContact;
  isProcessing: boolean;
  onEdit: () => void;
  onToggleTrust: () => void;
  onDelete: () => void;
}

/**
 * One contact: the name, the friend code once and whole, and the actions. A
 * contact without a nickname or a name of their own is named by the code.
 */
function ContactCard({
  contact,
  isProcessing,
  onEdit,
  onToggleTrust,
  onDelete,
}: ContactCardProps): React.ReactElement {
  const name = contact.nickname || contact.displayName;
  const ownName =
    name !== contact.displayName && contact.displayName !== contact.friendCode
      ? contact.displayName
      : null;

  return (
    <Card variant="dark">
      <div className="flex items-start gap-4">
        <div
          aria-hidden="true"
          className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl ${getAvatarColor(contact.id)} shadow-lg`}
        >
          <span className="text-lg font-bold text-white/90">
            {getAvatarInitials(name)}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-text-theme-primary min-w-0 font-semibold break-words">
              {name}
            </h2>
            {contact.isTrusted && (
              <Badge variant="emerald" size="sm" className="flex-shrink-0">
                Trusted
              </Badge>
            )}
          </div>
          {ownName && (
            <p className="text-text-theme-secondary truncate text-sm">
              {ownName}
            </p>
          )}
          {name !== contact.friendCode && (
            <p className="text-text-theme-primary mt-1 font-mono text-sm break-all">
              {contact.friendCode}
            </p>
          )}
          {contact.notes && (
            <p className="text-text-theme-secondary mt-2 line-clamp-1 text-sm">
              {contact.notes}
            </p>
          )}
        </div>
      </div>

      <div className="border-border-theme-subtle/50 mt-4 flex items-center justify-end gap-2 border-t pt-4">
        <IconButton
          icon="edit"
          label="Edit nickname & notes"
          onClick={onEdit}
          disabled={isProcessing}
        />
        <IconButton
          icon={contact.isTrusted ? 'shield-check' : 'shield-alert'}
          label={contact.isTrusted ? 'Remove trust' : 'Mark as trusted'}
          onClick={onToggleTrust}
          disabled={isProcessing}
          className={contact.isTrusted ? 'enabled:text-emerald-400' : ''}
        />
        <IconButton
          icon="trash"
          label="Delete contact"
          onClick={onDelete}
          disabled={isProcessing}
          className="enabled:text-red-400/70 enabled:hover:text-red-400"
        />
      </div>
    </Card>
  );
}

export interface ContactListProps {
  contacts: IContact[];
  onEdit: (contact: IContact) => void;
  onToggleTrust: (contact: IContact) => Promise<void>;
  onDelete: (contact: IContact) => Promise<void>;
}

export function ContactList({
  contacts,
  onEdit,
  onToggleTrust,
  onDelete,
}: ContactListProps): React.ReactElement {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<IContact | null>(null);

  const handleToggleTrust = async (contact: IContact) => {
    setProcessingId(contact.id);
    try {
      await onToggleTrust(contact);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = async (contact: IContact) => {
    setProcessingId(contact.id);
    try {
      await onDelete(contact);
      setDeleting(null);
    } finally {
      setProcessingId(null);
    }
  };

  if (contacts.length === 0) {
    return (
      <EmptyState
        icon={
          <AppIcon
            name="players"
            size="hero"
            className="text-text-theme-muted mx-auto"
          />
        }
        title="No contacts yet"
        message="Contacts are kept on this computer. MekStation cannot send them anything."
      />
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {contacts.map((contact) => (
          <ContactCard
            key={contact.id}
            contact={contact}
            isProcessing={processingId === contact.id}
            onEdit={() => onEdit(contact)}
            onToggleTrust={() => handleToggleTrust(contact)}
            onDelete={() => setDeleting(contact)}
          />
        ))}
      </div>
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete Contact?"
        confirmLabel="Delete Contact"
        busy={processingId !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) void handleDelete(deleting);
        }}
      >
        {deleting && (deleting.nickname || deleting.displayName)} is removed
        from your contacts. This cannot be undone.
      </ConfirmDialog>
    </>
  );
}
