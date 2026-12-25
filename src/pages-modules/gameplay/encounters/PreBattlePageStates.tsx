import React from 'react';

import {
  Button,
  Card,
  LoadingState,
  Notice,
  PageLayout,
} from '@/components/ui';
import { type EncounterHome } from '@/lib/encounters/encounterRouteIdentity';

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

export function PreBattleNotFound({
  home,
}: {
  readonly home: EncounterHome;
}): React.ReactElement {
  return (
    <PageLayout title="Encounter Not Found" {...home}>
      <Card>
        <p className="text-text-theme-secondary">
          The requested encounter could not be found.
        </p>
      </Card>
    </PageLayout>
  );
}
