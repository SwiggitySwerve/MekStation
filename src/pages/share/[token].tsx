/**
 * Share Link Handler Page
 *
 * Handles incoming share links by validating and redeeming tokens.
 * Displays content preview and import options.
 */

import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useState, useCallback } from 'react';

import type { IShareLink } from '@/types/vault';

import {
  Badge,
  Button,
  Card,
  LoadingState,
  PageLayout,
  StatList,
  StatRow,
} from '@/components/ui';
import { DesignHandOverNote } from '@/components/vault/DesignHandOverNote';
import { getLevelVariant } from '@/pages-modules/share/helpers';

// =============================================================================
// Types
// =============================================================================

interface RedeemResult {
  success: boolean;
  link?: IShareLink;
  error?: string;
  errorCode?: string;
}

interface ErrorPresentation {
  readonly title: string;
  readonly message: string;
}

const ERROR_PRESENTATIONS: Record<string, ErrorPresentation> = {
  NOT_FOUND: {
    title: 'Share Link Not Found',
    message: 'This share link does not exist or has been deleted.',
  },
  EXPIRED: {
    title: 'Share Link Expired',
    message: 'This share link has expired and is no longer valid.',
  },
  MAX_USES: {
    title: 'Share Link Used Up',
    message: 'This share link has reached its maximum number of uses.',
  },
  INACTIVE: {
    title: 'Share Link Inactive',
    message: 'This share link has been deactivated by its owner.',
  },
};

function errorPresentation(result: RedeemResult | null): ErrorPresentation {
  const knownError = result?.errorCode
    ? ERROR_PRESENTATIONS[result.errorCode]
    : undefined;
  return (
    knownError ?? {
      title: 'Invalid Share Link',
      message: result?.error || 'There was a problem with this share link.',
    }
  );
}

function ShareLinkErrorState({
  result,
  onTryAgain,
  onGoHome,
}: {
  readonly result: RedeemResult | null;
  readonly onTryAgain: () => void;
  readonly onGoHome: () => void;
}): React.JSX.Element {
  const presentation = errorPresentation(result);

  return (
    <PageLayout title={presentation.title} subtitle={presentation.message}>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onTryAgain}>
          Try Again
        </Button>
        <Button variant="primary" onClick={onGoHome}>
          Go Home
        </Button>
      </div>
    </PageLayout>
  );
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Format scope for display
 */
function formatScope(link: IShareLink): string {
  switch (link.scopeType) {
    case 'all':
      return 'All Vault Content';
    case 'category':
      return `All ${link.scopeCategory || 'Items'}`;
    case 'folder':
      return 'Shared Folder';
    case 'item':
      return 'Single Item';
    default:
      return link.scopeType;
  }
}

/**
 * Format permission level for display
 */
function formatLevel(level: string): string {
  switch (level) {
    case 'read':
      return 'View & Copy';
    case 'write':
      return 'View, Copy & Edit';
    case 'admin':
      return 'Full Access';
    default:
      return level;
  }
}

// =============================================================================
// Component
// =============================================================================

export default function ShareLinkPage(): React.JSX.Element {
  const router = useRouter();
  const { token } = router.query;

  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<RedeemResult | null>(null);

  // Redeem the share link on mount
  useEffect(() => {
    if (!token || typeof token !== 'string') {
      return;
    }

    const redeemLink = async () => {
      try {
        const response = await fetch('/api/vault/share/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });

        const data = (await response.json()) as RedeemResult;
        setResult(data);
      } catch (err) {
        setResult({
          success: false,
          error:
            err instanceof Error ? err.message : 'Failed to redeem share link',
        });
      } finally {
        setLoading(false);
      }
    };

    redeemLink();
  }, [token]);

  const handleGoHome = useCallback(() => {
    router.push('/');
  }, [router]);

  const handleTryAgain = useCallback(() => {
    setLoading(true);
    setResult(null);
    router.reload();
  }, [router]);

  // Loading state
  if (loading || !token) {
    return (
      <>
        <LoadingState fullPage message="Validating share link..." />
      </>
    );
  }

  // Error states
  if (!result?.success) {
    return (
      <ShareLinkErrorState
        result={result}
        onTryAgain={handleTryAgain}
        onGoHome={handleGoHome}
      />
    );
  }

  // Success state - show link details
  const link = result.link!;

  return (
    <>
      <Head>
        <title>Share Link - MekStation</title>
      </Head>
      <PageLayout
        title="Share Link"
        subtitle="This link was validated and one use was recorded. No content has been added to your vault."
      >
        <div className="max-w-md">
          <Card variant="dark" className="mb-4">
            <StatList>
              <StatRow label="Scope" value={formatScope(link)} mono={false} />
              <StatRow
                label="Permission"
                value={
                  <Badge variant={getLevelVariant(link.level)} size="sm">
                    {formatLevel(link.level)}
                  </Badge>
                }
              />
              {link.label && (
                <StatRow label="Label" value={link.label} mono={false} />
              )}
              <StatRow
                label="Uses"
                value={`${link.useCount}${link.maxUses ? ` / ${link.maxUses}` : ''}`}
                mono={false}
              />
              {link.expiresAt && (
                <StatRow
                  label="Expires"
                  value={new Date(link.expiresAt).toLocaleDateString()}
                  mono={false}
                />
              )}
            </StatList>
          </Card>
          <DesignHandOverNote />
          <Button variant="primary" onClick={handleGoHome}>
            Go Home
          </Button>
        </div>
      </PageLayout>
    </>
  );
}
