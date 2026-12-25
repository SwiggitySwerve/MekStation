import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { IChassisIndex } from '@/types/unit/ChassisIndex';

import { ChassisBrowser } from '@/components/compendium/chassis/ChassisBrowser';
import { ChassisDetail } from '@/components/compendium/chassis/ChassisDetail';
import { CompendiumLayout } from '@/components/compendium/CompendiumLayout';
import { Button, LoadingState, Notice } from '@/components/ui';

export default function ChassisPage(): React.ReactElement {
  const router = useRouter();
  const [index, setIndex] = useState<IChassisIndex | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    async function load() {
      try {
        const response = await fetch('/api/chassis', {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Chassis catalog unavailable');
        const data: IChassisIndex = await response.json();
        if (!controller.signal.aborted) setIndex(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const requestedId = router.query.chassis;
  const selected = index?.chassis.find((chassis) => chassis.id === requestedId);
  const breadcrumbs = requestedId
    ? [
        { label: 'Chassis Index', href: '/compendium/chassis' },
        { label: selected?.name ?? 'Chassis' },
      ]
    : [{ label: 'Chassis Index' }];

  return (
    <CompendiumLayout
      title={selected?.name ?? 'Chassis Index'}
      subtitle={
        selected
          ? selected.aliases.length > 0
            ? `Also known as ${selected.aliases.join(', ')}`
            : undefined
          : 'BattleMech chassis, alternate names and canonical variants.'
      }
      breadcrumbs={breadcrumbs}
      maxWidth="wide"
    >
      <Head>
        <title>{`${selected ? `${selected.name} · ` : ''}Chassis Index | MekStation`}</title>
      </Head>
      {error ? (
        <Notice
          action={
            <Button
              variant="primary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try Again
            </Button>
          }
        >
          The chassis catalog could not be loaded.
        </Notice>
      ) : !index || !router.isReady ? (
        <LoadingState message="Loading chassis index…" />
      ) : requestedId !== undefined ? (
        selected ? (
          <ChassisDetail chassis={selected} />
        ) : (
          <Notice>This chassis is not in the catalog.</Notice>
        )
      ) : (
        <ChassisBrowser index={index} />
      )}
    </CompendiumLayout>
  );
}
