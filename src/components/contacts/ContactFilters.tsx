import React from 'react';

import type { IContact, ContactStatus } from '@/types/vault';

import { AppIcon } from '@/components/ui/AppIcon';

// =============================================================================
// Shared Types
// =============================================================================

export interface ContactsResponse {
  contacts: IContact[];
  count: number;
}

export interface AddContactResponse {
  success: boolean;
  contact: IContact;
  error?: string;
}

export interface ErrorResponse {
  error: string;
}

// =============================================================================
// Display Helpers
// =============================================================================

export function formatLastSeen(lastSeenAt: string | null): string {
  if (!lastSeenAt) {
    return 'Never';
  }

  const lastSeen = new Date(lastSeenAt);
  const now = new Date();
  const diffMs = now.getTime() - lastSeen.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMinutes < 1) {
    return 'Just now';
  } else if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  } else if (diffHours < 24) {
    return `${diffHours}h ago`;
  } else if (diffDays < 7) {
    return `${diffDays}d ago`;
  } else {
    return lastSeen.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  }
}

export function truncateFriendCode(code: string): string {
  if (code.length <= 12) return code;
  return `${code.slice(0, 6)}...${code.slice(-4)}`;
}

export function getDisplayName(contact: IContact): {
  primary: string;
  secondary: string | null;
} {
  if (contact.nickname) {
    return { primary: contact.nickname, secondary: contact.displayName };
  }
  return { primary: contact.displayName, secondary: null };
}

export function getStatusDisplay(status: ContactStatus): {
  variant: 'emerald' | 'slate' | 'amber' | 'cyan';
  label: string;
} {
  switch (status) {
    case 'online':
      return { variant: 'emerald', label: 'Online' };
    case 'syncing':
      return { variant: 'cyan', label: 'Syncing' };
    case 'connecting':
      return { variant: 'amber', label: 'Connecting' };
    case 'offline':
    default:
      return { variant: 'slate', label: 'Offline' };
  }
}

export function getAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function getAvatarColor(id: string): string {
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

// =============================================================================
// Contact Filter Stats
// =============================================================================

export interface ContactFilterStatsProps {
  onlineCount: number;
  trustedCount: number;
}

export function ContactFilterStats({
  onlineCount,
  trustedCount,
}: ContactFilterStatsProps): React.ReactElement {
  return (
    <div className="mb-6 flex flex-wrap gap-4">
      <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
        <div className="h-2 w-2 rounded-full bg-emerald-500" />
        <span className="text-text-theme-secondary text-sm">
          <span className="text-text-theme-primary font-medium">
            {onlineCount}
          </span>{' '}
          online
        </span>
      </div>
      <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
        <AppIcon name="shield-check" className="text-emerald-400" />
        <span className="text-text-theme-secondary text-sm">
          <span className="text-text-theme-primary font-medium">
            {trustedCount}
          </span>{' '}
          trusted
        </span>
      </div>
    </div>
  );
}
