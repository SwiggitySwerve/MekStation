import Link from 'next/link';
import React from 'react';

import {
  Button,
  Card,
  LoadingState,
  Notice,
  PageLayout,
} from '@/components/ui';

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
      <LoadingState message="Loading encounter data..." />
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
        <Notice className="mb-6">{message}</Notice>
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
