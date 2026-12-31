import Link from 'next/link';
import React from 'react';

import {
  Button,
  buttonClasses,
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
      title="Pre-Battle"
      backLink={backLink}
      backLabel="Back to Encounters"
    >
      <LoadingState message="Loading the encounter…" />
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

/** The encounter is not there, or the server said so when a battle started. */
export function PreBattleNotFound({
  home,
}: {
  readonly home: EncounterHome;
}): React.ReactElement {
  return (
    <PageLayout title="Encounter Not Found" data-testid="pre-battle-not-found">
      <Notice
        action={
          <Link
            href={home.backLink}
            prefetch={false}
            className={buttonClasses('primary')}
          >
            {home.backLabel}
          </Link>
        }
      >
        This encounter no longer exists. Go back and choose another.
      </Notice>
    </PageLayout>
  );
}
