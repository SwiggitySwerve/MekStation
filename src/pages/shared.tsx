import Head from 'next/head';
import { useCallback, useEffect, useState } from 'react';

import type { ViewMode } from '@/pages-modules/shared/pageHelpers';
import type { ISharedItem } from '@/services/vault/sharedItems';

import { runFinishLoadingOperation } from '@/components/common/runUiOperation';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  PageError,
  PageLayout,
  LoadingState,
  TabPanel,
  Tabs,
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
  const [revoking, setRevoking] = useState<ISharedItem | null>(null);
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
      setRevoking(null);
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
        onRetry={() => {
          setLoading(true);
          void fetchSharedItems();
        }}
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
        subtitle="What others shared with you, and what you shared."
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
        <Tabs
          idBase="shared"
          label="Shared Items"
          tabs={[
            {
              id: 'received',
              label: 'Shared with Me',
              icon: 'inbox',
              count: sharedWithMe.length || undefined,
            },
            {
              id: 'shared',
              label: 'My Shared Items',
              icon: 'share',
              count: mySharedItems.length || undefined,
            },
          ]}
          active={viewMode}
          onChange={setViewMode}
          className="mb-6"
        />

        <TabPanel idBase="shared" active={viewMode}>
          <DesignHandOverNote />

          {currentItems.length === 0 ? (
            <EmptyState
              icon={
                <AppIcon
                  name={viewMode === 'received' ? 'inbox' : 'share'}
                  className="text-text-theme-muted"
                  size="hero"
                />
              }
              title={
                viewMode === 'received'
                  ? 'Nothing shared with you yet'
                  : "You haven't shared anything yet"
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {currentItems.map((item) => (
                <SharedItemCard
                  key={item.id}
                  item={item}
                  viewMode={viewMode}
                  isProcessing={processingId === item.id}
                  onView={() => handleView(item)}
                  onRevoke={() => setRevoking(item)}
                />
              ))}
            </div>
          )}
        </TabPanel>

        <ConfirmDialog
          isOpen={revoking !== null}
          title={
            viewMode === 'received' ? 'Remove from Library?' : 'Revoke Sharing?'
          }
          confirmLabel={viewMode === 'received' ? 'Remove' : 'Revoke Sharing'}
          busy={processingId !== null}
          onCancel={() => setRevoking(null)}
          onConfirm={() => {
            if (revoking) void handleRevoke(revoking);
          }}
        >
          {viewMode === 'received'
            ? `${revoking?.name} is removed from your library.`
            : `The people you shared ${revoking?.name} with lose it.`}{' '}
          This cannot be undone.
        </ConfirmDialog>
      </PageLayout>
    </>
  );
}
