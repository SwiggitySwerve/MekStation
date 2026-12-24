import Head from 'next/head';
import { useCallback, useEffect, useState } from 'react';

import type { ActionState } from '@/pages-modules/share/types';
import type { IShareLink } from '@/types/vault';

import { runBusyErrorOperation } from '@/components/common/runUiOperation';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageError,
  PageLayout,
  LoadingState,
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

export default function ManageShareLinksPage(): React.ReactElement {
  const [links, setLinks] = useState<IShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionState, setActionState] = useState<ActionState>(idleShareAction);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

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
      setDeleteConfirmId(null);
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
      />
    );
  }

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
            message="There are no stored share links."
          />
        ) : (
          <Card variant="dark" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead className="bg-surface-base">
                  <tr className="text-text-theme-secondary text-left text-xs tracking-wide uppercase">
                    <th className="px-4 py-3 font-medium">Label</th>
                    <th className="px-4 py-3 font-medium">Scope</th>
                    <th className="px-4 py-3 font-medium">Level</th>
                    <th className="px-4 py-3 text-center font-medium">Uses</th>
                    <th className="px-4 py-3 font-medium">Expires</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-border-theme-subtle/50 divide-y">
                  {links.map((link) => {
                    const status = getLinkStatus(link);
                    const expiry = formatExpiry(link.expiresAt);
                    const isProcessing = actionState.linkId === link.id;
                    const showDeleteConfirm = deleteConfirmId === link.id;

                    return (
                      <tr
                        key={link.id}
                        className={`transition-colors ${!link.isActive ? 'opacity-60' : 'hover:bg-surface-raised/30'} `}
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-col">
                            <span className="text-text-theme-primary text-sm font-medium">
                              {link.label || 'Untitled'}
                            </span>
                            <span className="text-text-theme-muted mt-0.5 font-mono text-xs">
                              {link.token.slice(0, 12)}...
                            </span>
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <span className="text-text-theme-secondary text-sm">
                            {getScopeDisplay(link)}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <Badge
                            variant={getLevelVariant(link.level)}
                            size="sm"
                          >
                            {link.level.charAt(0).toUpperCase() +
                              link.level.slice(1)}
                          </Badge>
                        </td>

                        <td className="px-4 py-3 text-center">
                          <span className="text-text-theme-secondary font-mono text-sm">
                            {link.useCount}
                            {link.maxUses !== null && (
                              <span className="text-text-theme-muted">
                                /{link.maxUses}
                              </span>
                            )}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <span
                            className={`text-sm ${
                              expiry.isExpired
                                ? 'text-red-400'
                                : 'text-text-theme-secondary'
                            }`}
                          >
                            {expiry.text}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <Badge variant={status.variant} size="sm">
                            {status.label}
                          </Badge>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {showDeleteConfirm ? (
                              <>
                                <Button
                                  variant="danger-confirm"
                                  size="sm"
                                  onClick={() => handleDelete(link)}
                                  disabled={isProcessing}
                                  isLoading={
                                    isProcessing &&
                                    actionState.type === 'delete'
                                  }
                                  className="text-xs"
                                >
                                  Confirm
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDeleteConfirmId(null)}
                                  disabled={isProcessing}
                                  className="text-xs"
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleToggleActive(link)}
                                  disabled={isProcessing}
                                  isLoading={
                                    isProcessing &&
                                    actionState.type === 'toggle'
                                  }
                                  title={
                                    link.isActive
                                      ? 'Deactivate link'
                                      : 'Activate link'
                                  }
                                  className={
                                    link.isActive
                                      ? 'text-amber-400'
                                      : 'text-text-theme-muted'
                                  }
                                >
                                  <AppIcon name="power" size="inline" />
                                </Button>

                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDeleteConfirmId(link.id)}
                                  disabled={isProcessing}
                                  title="Delete link"
                                  className="text-red-400/70 hover:text-red-400"
                                >
                                  <AppIcon name="trash" size="inline" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="bg-surface-base/50 border-border-theme-subtle/50 border-t px-4 py-3">
              <div className="text-text-theme-muted flex items-center justify-between text-xs">
                <span>
                  {links.filter((l) => l.isActive).length} active •{' '}
                  {links.filter((l) => !l.isActive).length} inactive
                </span>
                <span>
                  Total uses: {links.reduce((sum, l) => sum + l.useCount, 0)}
                </span>
              </div>
            </div>
          </Card>
        )}
      </PageLayout>
    </>
  );
}
