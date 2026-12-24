import Head from 'next/head';
import { useCallback, useEffect, useState } from 'react';

import type { ViewMode } from '@/pages-modules/shared/pageHelpers';
import type { ISharedItem } from '@/services/vault/sharedItems';

import { runFinishLoadingOperation } from '@/components/common/runUiOperation';
import {
  Button,
  EmptyState,
  PageError,
  PageLayout,
  LoadingState,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { DesignHandOverNote } from '@/components/vault/DesignHandOverNote';
import {
  fetchSharedItemsList,
  requestVaultSync,
  revokeSharedItem,
  sharedItemPath,
  withoutSharedItem,
} from '@/pages-modules/shared/pageHelpers';
import { SharedItemCard } from '@/pages-modules/shared/SharedItemCard';
import { logger } from '@/utils/logger';

export default function SharedPage(): React.ReactElement {
  const [sharedWithMe, setSharedWithMe] = useState<ISharedItem[]>([]);
  const [mySharedItems, setMySharedItems] = useState<ISharedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('received');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [revokeConfirmId, setRevokeConfirmId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const fetchSharedItems = useCallback(async () => {
    await runFinishLoadingOperation(
      setLoading,
      setError,
      'Failed to load shared items',
      async () => {
        const data = await fetchSharedItemsList();
        setSharedWithMe(data.sharedWithMe);
        setMySharedItems(data.mySharedItems);
      },
    );
  }, []);

  useEffect(() => {
    fetchSharedItems();
  }, [fetchSharedItems]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await requestVaultSync();
      await fetchSharedItems();
    } catch (err) {
      logger.error('Sync failed:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleView = (item: ISharedItem) => {
    window.location.href = sharedItemPath(item);
  };

  const handleRevoke = async (item: ISharedItem) => {
    setProcessingId(item.id);
    try {
      await revokeSharedItem(item.id, viewMode);
      if (viewMode === 'received') {
        setSharedWithMe((prev) => withoutSharedItem(prev, item.id));
      } else {
        setMySharedItems((prev) => withoutSharedItem(prev, item.id));
      }
      setRevokeConfirmId(null);
    } catch (err) {
      logger.error('Failed to revoke:', err);
    } finally {
      setProcessingId(null);
    }
  };

  const currentItems = viewMode === 'received' ? sharedWithMe : mySharedItems;

  if (loading) {
    return <LoadingState fullPage message="Loading shared items..." />;
  }

  if (error) {
    return (
      <PageError
        title="Error Loading Shared Items"
        message={error}
        backLink="/"
        backLabel="Return Home"
      />
    );
  }

  return (
    <>
      <Head>
        <title>Shared Items | MekStation</title>
      </Head>

      <PageLayout
        title="Shared Items"
        subtitle="View items shared with you and manage your shared content"
        maxWidth="wide"
        backLink={{ href: '/', label: 'Home' }}
        headerContent={
          <Button
            variant="secondary"
            onClick={handleSync}
            disabled={isSyncing}
            isLoading={isSyncing}
            leftIcon={<AppIcon name="refresh" size="inline" />}
          >
            Sync Now
          </Button>
        }
      >
        <div className="mb-6 flex gap-2">
          <Button
            variant={viewMode === 'received' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('received')}
            leftIcon={<AppIcon name="inbox" size="inline" />}
            className={
              viewMode === 'received'
                ? 'enabled:bg-cyan-600 enabled:hover:bg-cyan-500'
                : ''
            }
          >
            Shared with Me
            {sharedWithMe.length > 0 && (
              <span className="ml-2 rounded bg-white/20 px-1.5 py-0.5 text-xs">
                {sharedWithMe.length}
              </span>
            )}
          </Button>
          <Button
            variant={viewMode === 'shared' ? 'primary' : 'secondary'}
            onClick={() => setViewMode('shared')}
            leftIcon={<AppIcon name="share" size="inline" />}
            className={
              viewMode === 'shared'
                ? 'enabled:bg-violet-600 enabled:hover:bg-violet-500'
                : ''
            }
          >
            My Shared Items
            {mySharedItems.length > 0 && (
              <span className="ml-2 rounded bg-white/20 px-1.5 py-0.5 text-xs">
                {mySharedItems.length}
              </span>
            )}
          </Button>
        </div>

        <DesignHandOverNote />

        {currentItems.length === 0 ? (
          <EmptyState
            icon={
              viewMode === 'received' ? (
                <AppIcon
                  name="inbox"
                  className="text-text-theme-muted mx-auto"
                  size="hero"
                />
              ) : (
                <AppIcon
                  name="share"
                  className="text-text-theme-muted mx-auto"
                  size="hero"
                />
              )
            }
            title={
              viewMode === 'received'
                ? 'Nothing shared with you yet'
                : "You haven't shared anything yet"
            }
            message={
              viewMode === 'received'
                ? 'Nothing has been shared with this vault.'
                : 'This vault has not shared anything.'
            }
          />
        ) : (
          <>
            <div className="mb-6 flex flex-wrap gap-4">
              <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
                <div className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-text-theme-secondary text-sm">
                  <span className="text-text-theme-primary font-medium">
                    {
                      currentItems.filter((i) => i.syncStatus === 'synced')
                        .length
                    }
                  </span>{' '}
                  synced
                </span>
              </div>
              <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
                <div className="h-2 w-2 rounded-full bg-amber-500" />
                <span className="text-text-theme-secondary text-sm">
                  <span className="text-text-theme-primary font-medium">
                    {
                      currentItems.filter((i) => i.syncStatus === 'pending')
                        .length
                    }
                  </span>{' '}
                  pending
                </span>
              </div>
              {currentItems.filter((i) => i.syncStatus === 'conflict').length >
                0 && (
                <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
                  <div className="h-2 w-2 rounded-full bg-red-500" />
                  <span className="text-text-theme-secondary text-sm">
                    <span className="text-text-theme-primary font-medium">
                      {
                        currentItems.filter((i) => i.syncStatus === 'conflict')
                          .length
                      }
                    </span>{' '}
                    conflicts
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {currentItems.map((item) => (
                <SharedItemCard
                  key={item.id}
                  item={item}
                  viewMode={viewMode}
                  isProcessing={processingId === item.id}
                  showRevokeConfirm={revokeConfirmId === item.id}
                  onView={() => handleView(item)}
                  onRevoke={() => setRevokeConfirmId(item.id)}
                  onConfirmRevoke={() => handleRevoke(item)}
                  onCancelRevoke={() => setRevokeConfirmId(null)}
                />
              ))}
            </div>
          </>
        )}
      </PageLayout>
    </>
  );
}
