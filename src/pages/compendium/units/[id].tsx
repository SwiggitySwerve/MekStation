/**
 * Canonical Unit Detail Page (Compendium Section)
 * Displays full details for a single canonical unit.
 */
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { CompendiumLayout } from '@/components/compendium';
import { LoadingState, PageError } from '@/components/ui';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { UnitDetailFacts } from '@/pages-modules/units/UnitDetailFacts';
import { IUnitDetails } from '@/types/pages';
import { isLookUpOnlyFamily, isUnitFamily } from '@/types/unit/UnitIndex';
import { composeUnitName, fullChassis } from '@/utils/unit/composeUnitName';

// Loaded only for these families: it names the guns from the equipment catalog.
const LookUpUnitPage = dynamic(
  () => import('@/pages-modules/units/LookUpUnitPage'),
  { loading: () => <LoadingState fullPage message="Loading unit data..." /> },
);

function unitDisplayName(unit: IUnitDetails): string {
  return (
    unit.name ||
    composeUnitName(
      fullChassis({ chassis: unit.chassis ?? '', clanName: unit.clanName }),
      unit.model || unit.variant || '',
    )
  );
}

export default function CanonicalUnitDetailPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  const family = router.query.family ?? 'battlemechs';
  const listHref = `/compendium/units${isUnitFamily(family) && family !== 'battlemechs' ? `?family=${family}` : ''}`;

  const [unit, setUnit] = useState<IUnitDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || typeof id !== 'string') return;
    if (!isUnitFamily(family)) {
      setError('Invalid unit family');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setUnit(null);

    async function fetchUnit() {
      try {
        const response = await fetch(
          `/api/units?id=${encodeURIComponent(id as string)}${family === 'battlemechs' ? '' : `&family=${family}`}`,
          { signal: controller.signal },
        );
        const data = (await response.json()) as {
          success: boolean;
          data?: IUnitDetails;
          error?: string;
        };

        if (controller.signal.aborted) return;
        if (data.success && data.data) {
          setUnit(data.data);
        } else {
          setError(data.error || 'Unit not found');
        }
      } catch {
        if (!controller.signal.aborted) setError('Failed to load unit');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    fetchUnit();
    return () => controller.abort();
  }, [id, family]);

  if (loading) {
    return <LoadingState fullPage message="Loading unit data..." />;
  }

  if (error || !unit || !isUnitFamily(family)) {
    return (
      <PageError
        title="Unit Not Found"
        message={error || 'The requested unit could not be found.'}
        backLink={listHref}
        backLabel="Back to Unit Database"
      />
    );
  }

  const displayName = unitDisplayName(unit);
  if (isLookUpOnlyFamily(family))
    return (
      <LookUpUnitPage
        unit={unit}
        displayName={displayName}
        listHref={listHref}
      />
    );

  return (
    <CompendiumLayout
      title={displayName}
      breadcrumbs={[{ label: 'Units', href: listHref }, { label: displayName }]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2 sm:max-w-sm sm:justify-end">
          <UnitComparisonLink source="canonical" id={unit.id} family={family} />
          <OpenDesignButton
            key={`${family}:${unit.id}`}
            source="canonical"
            id={unit.id}
            family={family}
            unitType={unit.unitType}
          />
        </div>
      }
    >
      <UnitDetailFacts unit={unit} family={family} />
    </CompendiumLayout>
  );
}
