import { useRouter } from 'next/router';

import type { ViewMode } from '@/pages-modules/shared/pageHelpers';
import type { ISharedItem } from '@/services/vault/sharedItems';

import { Badge, Card, IconButton } from '@/components/ui';
import {
  getLevelVariant,
  getSyncStatusDisplay,
  getTypeDisplay,
} from '@/pages-modules/shared/helpers';
import { sharedItemPath } from '@/pages-modules/shared/pageHelpers';
import { formatDate, formatRelativeTime } from '@/utils/formatting';

interface SharedItemCardProps {
  item: ISharedItem;
  viewMode: ViewMode;
  isProcessing: boolean;
  onRevoke: () => void;
}

/** Who an item is shared with: up to three names, then how many more. */
function recipients({ sharedWith = [] }: ISharedItem): string {
  if (sharedWith.length === 0) return 'No one';
  const names = sharedWith.slice(0, 3).map((recipient) => recipient.name);
  const more = sharedWith.length - names.length;
  return `${names.join(', ')}${more > 0 ? ` +${more} more` : ''}`;
}

export function SharedItemCard({
  item,
  viewMode,
  isProcessing,
  onRevoke,
}: SharedItemCardProps): React.ReactElement {
  const typeDisplay = getTypeDisplay(item.type);
  const syncStatus = getSyncStatusDisplay(item.syncStatus);
  const path = sharedItemPath(item);
  const router = useRouter();

  return (
    <Card variant="dark">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`bg-surface-raised/50 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${typeDisplay.color}`}
            >
              {typeDisplay.icon}
            </div>

            <div className="min-w-0">
              <h3 className="text-text-theme-primary truncate font-semibold">
                {item.name}
              </h3>
              <p className="text-text-theme-muted text-xs">
                {typeDisplay.label}
              </p>
            </div>
          </div>

          <Badge variant={syncStatus.variant} size="sm">
            {syncStatus.label}
          </Badge>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <span className="text-text-theme-muted mb-1 block text-xs">
              {viewMode === 'received' ? 'From' : 'Shared With'}
            </span>
            <span className="text-text-theme-secondary font-medium">
              {viewMode === 'received' ? item.ownerName : recipients(item)}
            </span>
          </div>

          <div>
            <span className="text-text-theme-muted mb-1 block text-xs">
              Permission
            </span>
            <Badge variant={getLevelVariant(item.level)} size="sm">
              {item.level.charAt(0).toUpperCase() + item.level.slice(1)}
            </Badge>
          </div>

          <div>
            <span className="text-text-theme-muted mb-1 block text-xs">
              Shared
            </span>
            <span className="text-text-theme-secondary">
              {formatDate(item.sharedAt)}
            </span>
          </div>

          <div>
            <span className="text-text-theme-muted mb-1 block text-xs">
              Last Sync
            </span>
            <span className="text-text-theme-secondary">
              {formatRelativeTime(item.lastSyncAt)}
            </span>
          </div>
        </div>

        <div className="border-border-theme-subtle/50 mt-4 flex items-center justify-end gap-2 border-t pt-4">
          {path && (
            <IconButton
              icon="eye"
              label="View item"
              onClick={() => {
                void router.push(path);
              }}
              disabled={isProcessing}
            />
          )}
          <IconButton
            icon="trash"
            label={
              viewMode === 'received' ? 'Remove from library' : 'Revoke sharing'
            }
            onClick={onRevoke}
            disabled={isProcessing}
            className="enabled:text-red-400/70 enabled:hover:text-red-400"
          />
        </div>
      </div>
    </Card>
  );
}
