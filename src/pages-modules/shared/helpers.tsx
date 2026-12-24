import type { ISharedItem } from '@/services/vault/sharedItems';
import type { PermissionLevel, ShareableContentType } from '@/types/vault';

import { AppIcon } from '@/components/ui/AppIcon';

export function getTypeDisplay(type: ShareableContentType | 'folder'): {
  icon: React.ReactNode;
  label: string;
  color: string;
} {
  switch (type) {
    case 'unit':
      return {
        icon: <AppIcon name="mech" />,
        label: 'Unit',
        color: 'text-cyan-400',
      };
    case 'pilot':
      return {
        icon: <AppIcon name="pilot" />,
        label: 'Pilot',
        color: 'text-violet-400',
      };
    case 'force':
      return {
        icon: <AppIcon name="force" />,
        label: 'Force',
        color: 'text-amber-400',
      };
    case 'encounter':
      return {
        icon: <AppIcon name="encounter" />,
        label: 'Encounter',
        color: 'text-rose-400',
      };
    case 'folder':
      return {
        icon: <AppIcon name="folder" />,
        label: 'Folder',
        color: 'text-emerald-400',
      };
    default:
      return {
        icon: <AppIcon name="document" />,
        label: 'Item',
        color: 'text-text-theme-secondary',
      };
  }
}

export function getLevelVariant(
  level: PermissionLevel,
): 'emerald' | 'amber' | 'violet' {
  switch (level) {
    case 'read':
      return 'emerald';
    case 'write':
      return 'amber';
    case 'admin':
      return 'violet';
    default:
      return 'emerald';
  }
}

export function getSyncStatusDisplay(status: ISharedItem['syncStatus']): {
  variant: 'emerald' | 'amber' | 'red' | 'slate';
  label: string;
} {
  switch (status) {
    case 'synced':
      return { variant: 'emerald', label: 'Synced' };
    case 'pending':
      return { variant: 'amber', label: 'Pending' };
    case 'conflict':
      return { variant: 'red', label: 'Conflict' };
    case 'offline':
    default:
      return { variant: 'slate', label: 'Offline' };
  }
}
