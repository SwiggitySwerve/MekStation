import Head from 'next/head';
import { useCallback, useEffect, useState } from 'react';

import type { ActionState } from '@/pages-modules/share/types';
import type { IShareLink } from '@/types/vault';

import { runBusyErrorOperation } from '@/components/common/runUiOperation';
import {
  Badge,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  IconButton,
  PageError,
  PageLayout,
  LoadingState,
  type DataColumn,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { DesignHandOverNote } from '@/components/vault/DesignHandOverNote';
import {
  getLevelVariant,
  getLinkStatus,
  getScopeDisplay,
} from '@/pages-modules/share/helpers';
import {
  deleteShareLink,
  fetchShareLinksList,
  idleShareAction,
  replaceShareLinkActive,
  shareLinksSubtitle,
  updateShareLinkActive,
  withoutShareLink,
} from '@/pages-modules/share/pageHelpers';
import { formatExpiry } from '@/utils/formatting';
import { logger } from '@/utils/logger';

function levelName(level: string): string {
  return level.charAt(0).toUpperCase() + level.slice(1);
}

function usesText({ useCount, maxUses }: IShareLink): string {
  return maxUses === null ? `${useCount}` : `${useCount}/${maxUses}`;
}

export default function ManageShareLinksPage(): React.ReactElement {
  const [links, setLinks] = useState<IShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionState, setActionState] = useState<ActionState>(idleShareAction);
  const [deleting, setDeleting] = useState<IShareLink | null>(null);

  const fetchLinks = useCallback(async () => {
    await runBusyErrorOperation(
      setLoading,
      setError,
      'Failed to load share links',
      async () => {
        setLinks(await fetchShareLinksList());
      },
    );
  }, []);

  useEffect(() => {
    fetchLinks();
  }, [fetchLinks]);

  const handleToggleActive = async (link: IShareLink) => {
    setActionState({ linkId: link.id, type: 'toggle' });
    try {
      await updateShareLinkActive(link);
      setLinks((prev) => replaceShareLinkActive(prev, link.id));
    } catch (err) {
      logger.error('Failed to toggle:', err);
    } finally {
      setActionState({ linkId: null, type: null });
    }
  };

  const handleDelete = async (link: IShareLink) => {
    setActionState({ linkId: link.id, type: 'delete' });
    try {
      await deleteShareLink(link.id);
      setLinks((prev) => withoutShareLink(prev, link.id));
      setDeleting(null);
    } catch (err) {
      logger.error('Failed to delete:', err);
    } finally {
      setActionState({ linkId: null, type: null });
    }
  };

  if (loading) {
    return <LoadingState fullPage message="Loading share links..." />;
  }

  if (error) {
    return (
      <PageError
        title="Error Loading Share Links"
        message={error}
        backLink="/"
        backLabel="Return Home"
        onRetry={() => void fetchLinks()}
      />
    );
  }

  // A phone has no room for the middle columns; they stand under the label.
  const wide = 'max-md:hidden';
  const columns: DataColumn<IShareLink>[] = [
    {
      key: 'label',
      header: 'Label',
      cell: (link) => (
        <div className="flex flex-col">
          <span className="text-text-theme-primary font-medium">
            {link.label || 'Untitled'}
          </span>
          <span className="text-text-theme-secondary text-xs md:hidden">
            {getScopeDisplay(link)} · {levelName(link.level)} · Uses{' '}
            {usesText(link)} · Expires {formatExpiry(link.expiresAt).text}
          </span>
        </div>
      ),
    },
    { key: 'scope', header: 'Scope', className: wide, cell: getScopeDisplay },
    {
      key: 'level',
      header: 'Level',
      className: wide,
      cell: (link) => (
        <Badge variant={getLevelVariant(link.level)} size="sm">
          {levelName(link.level)}
        </Badge>
      ),
    },
    {
      key: 'uses',
      header: 'Uses',
      numeric: true,
      className: wide,
      cell: (link) => <span className="font-mono">{usesText(link)}</span>,
    },
    {
      key: 'expires',
      header: 'Expires',
      className: wide,
      cell: (link) => {
        const expiry = formatExpiry(link.expiresAt);
        return (
          <span className={expiry.isExpired ? 'text-red-400' : ''}>
            {expiry.text}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      cell: (link) => {
        const status = getLinkStatus(link);
        return (
          <Badge variant={status.variant} size="sm">
            {status.label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (link) => {
        const isProcessing = actionState.linkId === link.id;
        const isToggling = isProcessing && actionState.type === 'toggle';
        return (
          <div className="flex items-center justify-end gap-1">
            <IconButton
              icon={isToggling ? 'loader' : 'power'}
              label={link.isActive ? 'Deactivate link' : 'Activate link'}
              onClick={() => handleToggleActive(link)}
              disabled={isProcessing}
              className={`${link.isActive ? '[&>svg]:text-amber-400' : ''} ${isToggling ? '[&>svg]:animate-spin' : ''}`}
            />
            <IconButton
              icon="trash"
              label="Delete link"
              onClick={() => setDeleting(link)}
              disabled={isProcessing}
              className="[&>svg]:text-red-400"
            />
          </div>
        );
      },
    },
  ];
  // An inactive link reads dimmed across its whole row.
  const rowColumns = columns.map((column) => ({
    ...column,
    cell: (link: IShareLink) => (
      <div className={link.isActive ? '' : 'opacity-60'}>
        {column.cell(link)}
      </div>
    ),
  }));

  return (
    <>
      <Head>
        <title>Manage Share Links | MekStation</title>
      </Head>

      <PageLayout
        title="Share Links"
        subtitle={shareLinksSubtitle(links.length)}
        maxWidth="wide"
        backLink={{ href: '/', label: 'Home' }}
      >
        <DesignHandOverNote />
        {links.length === 0 ? (
          <EmptyState
            icon={
              <AppIcon
                name="link"
                className="text-text-theme-muted mx-auto"
                size="hero"
              />
            }
            title="No share links yet"
          />
        ) : (
          <Card variant="dark" className="overflow-hidden">
            <DataTable
              label="Share Links"
              columns={rowColumns}
              rows={links}
              rowKey={(link) => link.id}
            />
          </Card>
        )}
        <ConfirmDialog
          isOpen={deleting !== null}
          title="Delete Link?"
          confirmLabel="Delete Link"
          busy={actionState.type === 'delete'}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            if (deleting) void handleDelete(deleting);
          }}
        >
          {deleting?.label || 'This link'} stops working. This cannot be undone.
        </ConfirmDialog>
      </PageLayout>
    </>
  );
}
