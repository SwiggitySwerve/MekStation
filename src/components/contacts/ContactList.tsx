import { useState } from 'react';

import type { IContact, ContactStatus } from '@/types/vault';

import { Card, Badge, Button, EmptyState } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { ContactCardActions } from './ContactDeleteDialog';
import {
  formatLastSeen,
  truncateFriendCode,
  getDisplayName,
  getStatusDisplay,
  getAvatarInitials,
  getAvatarColor,
  ContactFilterStats,
} from './ContactFilters';

interface ContactCardProps {
  contact: IContact;
  status: ContactStatus;
  isProcessing: boolean;
  showDeleteConfirm: boolean;
  onEdit: () => void;
  onToggleTrust: () => void;
  onDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}

function ContactCard({
  contact,
  status,
  isProcessing,
  showDeleteConfirm,
  onEdit,
  onToggleTrust,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
}: ContactCardProps): React.ReactElement {
  const displayName = getDisplayName(contact);
  const statusDisplay = getStatusDisplay(status);
  const avatarColor = getAvatarColor(contact.id);
  const initials = getAvatarInitials(displayName.primary);

  return (
    <Card
      variant="dark"
      className="group hover:border-border-theme relative overflow-hidden transition-all duration-200"
    >
      {/* Subtle gradient overlay on hover */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-cyan-500/0 to-violet-500/0 transition-all duration-300 group-hover:from-cyan-500/5 group-hover:to-violet-500/5" />

      <div className="relative flex items-start gap-4">
        {/* Avatar */}
        <div
          className={`relative h-14 w-14 flex-shrink-0 rounded-xl ${avatarColor} flex items-center justify-center shadow-lg`}
        >
          <span className="text-lg font-bold text-white/90">{initials}</span>
          {/* Status indicator dot */}
          <div
            className={`border-surface-base absolute -right-1 -bottom-1 h-4 w-4 rounded-full border-2 ${
              status === 'online'
                ? 'bg-emerald-500'
                : status === 'syncing'
                  ? 'animate-pulse bg-cyan-500'
                  : status === 'connecting'
                    ? 'animate-pulse bg-amber-500'
                    : 'bg-surface-raised'
            }`}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-text-theme-primary truncate font-semibold">
                  {displayName.primary}
                </h3>
                {contact.isTrusted && (
                  <AppIcon name="shield-check" className="text-emerald-400" />
                )}
              </div>
              {displayName.secondary && (
                <p className="text-text-theme-muted truncate text-sm">
                  {displayName.secondary}
                </p>
              )}
            </div>

            <Badge
              variant={statusDisplay.variant}
              size="sm"
              className="flex-shrink-0"
            >
              {status === 'syncing' && (
                <AppIcon name="sensors" className="mr-1 animate-pulse" />
              )}
              {statusDisplay.label}
            </Badge>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <span className="text-text-theme-muted bg-surface-raised/50 rounded px-2 py-0.5 font-mono text-xs">
              {truncateFriendCode(contact.friendCode)}
            </span>
            <span className="text-text-theme-muted text-xs">
              Last seen: {formatLastSeen(contact.lastSeenAt)}
            </span>
          </div>

          {contact.notes && (
            <p className="text-text-theme-secondary mt-2 line-clamp-1 text-sm">
              {contact.notes}
            </p>
          )}

          {!contact.isTrusted && (
            <div className="mt-2 flex items-center gap-1.5 text-xs text-amber-400/80">
              <AppIcon name="shield-alert" />
              <span>Unverified</span>
            </div>
          )}
        </div>
      </div>

      <ContactCardActions
        isTrusted={contact.isTrusted}
        isProcessing={isProcessing}
        showDeleteConfirm={showDeleteConfirm}
        onEdit={onEdit}
        onToggleTrust={onToggleTrust}
        onDelete={onDelete}
        onConfirmDelete={onConfirmDelete}
        onCancelDelete={onCancelDelete}
      />
    </Card>
  );
}

export interface ContactListProps {
  contacts: IContact[];
  contactStatuses: Record<string, ContactStatus>;
  onEdit: (contact: IContact) => void;
  onToggleTrust: (contact: IContact) => Promise<void>;
  onDelete: (contact: IContact) => Promise<void>;
  onOpenAddDialog: () => void;
}

export function ContactList({
  contacts,
  contactStatuses,
  onEdit,
  onToggleTrust,
  onDelete,
  onOpenAddDialog,
}: ContactListProps): React.ReactElement {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const trustedCount = contacts.filter((c) => c.isTrusted).length;
  const onlineCount = Object.values(contactStatuses).filter(
    (s) => s === 'online',
  ).length;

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
      setDeleteConfirmId(null);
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
        action={
          <Button
            variant="primary"
            onClick={onOpenAddDialog}
            leftIcon={<AppIcon name="add-person" />}
            className="enabled:bg-cyan-600 enabled:hover:bg-cyan-500"
          >
            Add Your First Contact
          </Button>
        }
      />
    );
  }

  return (
    <>
      <ContactFilterStats
        onlineCount={onlineCount}
        trustedCount={trustedCount}
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {contacts.map((contact) => (
          <ContactCard
            key={contact.id}
            contact={contact}
            status={contactStatuses[contact.id] || 'offline'}
            isProcessing={processingId === contact.id}
            showDeleteConfirm={deleteConfirmId === contact.id}
            onEdit={() => onEdit(contact)}
            onToggleTrust={() => handleToggleTrust(contact)}
            onDelete={() => setDeleteConfirmId(contact.id)}
            onConfirmDelete={() => handleDelete(contact)}
            onCancelDelete={() => setDeleteConfirmId(null)}
          />
        ))}
      </div>
    </>
  );
}
