/** @spec openspec/specs/encounter-system/spec.md */
import Link from 'next/link';
import React from 'react';

import { InlineErrorMessage } from '@/components/common/InlineErrorMessage';
import { Button, Card, PageLayout } from '@/components/ui';

interface PreBattleLoadingProps {
  backLink: string;
}

export function PreBattleLoading({
  backLink,
}: PreBattleLoadingProps): React.ReactElement {
  return (
    <PageLayout
      title="Loading..."
      backLink={backLink}
      backLabel="Back to Encounters"
    >
      <div className="flex items-center justify-center py-16">
        <div className="text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-cyan-500 border-t-transparent" />
          <p className="text-text-theme-muted">Loading encounter data...</p>
        </div>
      </div>
    </PageLayout>
  );
}

interface IPreBattleLoadErrorProps {
  readonly backLink: string;
  readonly message: string;
  readonly reload: () => void;
}

export function PreBattleLoadError({
  backLink,
  message,
  reload,
}: IPreBattleLoadErrorProps): React.ReactElement {
  return (
    <PageLayout
      title="Encounter unavailable"
      backLink={backLink}
      backLabel="Back to Encounter"
      data-testid="pre-battle-load-error"
    >
      <Card className="p-6">
        <div role="alert">
          <InlineErrorMessage message={message} />
        </div>
        <Button onClick={reload}>Reload encounter</Button>
      </Card>
    </PageLayout>
  );
}

export function PreBattleNotFound(): React.ReactElement {
  return (
    <PageLayout
      title="Encounter Not Found"
      backLink="/gameplay/encounters"
      backLabel="Back to Encounters"
    >
      <Card>
        <p className="text-text-theme-secondary">
          The requested encounter could not be found.
        </p>
        <Link
          href="/gameplay/encounters"
          className="text-accent mt-4 inline-block hover:underline"
        >
          Return to Encounters
        </Link>
      </Card>
    </PageLayout>
  );
}
