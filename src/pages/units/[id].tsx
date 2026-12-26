import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type { UnitData } from '@/pages-modules/units/detail.types';

import {
  Card,
  CardSection,
  LoadingState,
  PageError,
  PageLayout,
  StatList,
  StatRow,
  WeightClassBadge,
} from '@/components/ui';
import { SavedDesignEligibility } from '@/components/units/SavedDesignEligibility';
import { ShareDesignLink } from '@/components/units/ShareDesignLink';
import { UnitDesignDownloads } from '@/components/units/UnitDesignDownloads';
import {
  useRestoreVersion,
  useVersionHistory,
  useViewedVersion,
} from '@/components/units/useVersionHistory';
import { VersionHistory } from '@/components/units/VersionHistory';
import { VersionHistoryRestoreDialog } from '@/components/units/VersionHistoryRestoreDialog';
import {
  VersionHistoryOutcome,
  VersionHistoryViewNotice,
} from '@/components/units/VersionHistoryViewNotice';
import { lastListAddress } from '@/hooks/useAddressFilters';
import { buildDesignCompareHref } from '@/pages-modules/compare/designCompareRoute';
import {
  parseUnitFields,
  resolveWeightClass,
  savedUnitDetails,
  savedUnitFamily,
} from '@/pages-modules/units/detail.parse';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { UnitDetailFacts } from '@/pages-modules/units/UnitDetailFacts';
import { isReadOnlyUnitDefinition } from '@/services/units/unitLoaderService/definitionTypes';
import {
  readJson,
  refusalText,
  sendRequest,
  untilAnswered,
} from '@/utils/loadJson';

/** When this version was made. */
function UnitInformationCard({ unit }: { readonly unit: UnitData }) {
  return (
    <Card variant="dark">
      <CardSection title="Unit Information" />
      <StatList>
        <StatRow label="Version" value={`v${unit.currentVersion}`} />
        <StatRow
          label="Created"
          value={new Date(unit.createdAt).toLocaleDateString()}
        />
        <StatRow
          label="Last Updated"
          value={new Date(unit.updatedAt).toLocaleDateString()}
        />
      </StatList>
    </Card>
  );
}

export default function CustomUnitDetailPage(): React.ReactElement {
  const router = useRouter();
  const { id } = router.query;
  if (!id || typeof id !== 'string')
    return <LoadingState fullPage message="Loading unit data..." />;
  return <SavedUnitDetail key={id} id={id} />;
}

const NOT_LOADED = 'The unit could not be loaded';
const NOT_IN_LIBRARY =
  'This unit is not in your library. It may have been deleted.';

/** The library's current record for `id`, or the reason the page shows. */
async function loadSavedUnit(
  id: string,
  signal?: AbortSignal,
): Promise<UnitData | string> {
  const response = await sendRequest(
    NOT_LOADED,
    `/api/units/custom/${encodeURIComponent(id)}`,
    { signal },
  );
  // The server's own answer names the unit by its id, which means nothing here.
  if (response.status === 404) return NOT_IN_LIBRARY;
  if (!response.ok) return refusalText(response, NOT_LOADED);
  const data = await readJson<UnitData>(NOT_LOADED, response);
  if (!data.chassis || data.id !== id) return 'Unit not found';
  // A saved support vehicle without a known motion type has no class
  // (the owner throws, 3.2.9): the caller shows the error state.
  resolveWeightClass(data);
  return data;
}

function SavedUnitDetail({ id }: { readonly id: string }): React.ReactElement {
  const router = useRouter();
  const [unit, setUnit] = useState<UnitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** What the page says while the server gives no answer. */
  const [noAnswer, setNoAnswer] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();

    untilAnswered(
      () => loadSavedUnit(id, controller.signal),
      setNoAnswer,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (typeof result === 'string') setError(result);
        else setUnit(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Failed to load unit');
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setNoAnswer(null);
        setLoading(false);
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [id]);

  const listHref = lastListAddress('/units');
  const currentHref = `/units/${encodeURIComponent(id)}`;
  /** Shows the newest saved version, on the page's plain address. */
  const reloadAfterRestore = async () => {
    const result = await loadSavedUnit(id);
    if (typeof result === 'string') throw new Error(result);
    if (!mounted.current) return;
    setUnit(result);
    if (router.query.version !== undefined) void router.replace(currentHref);
  };

  const viewed = useViewedVersion(id, unit, router.query.version);
  const history = useVersionHistory(id, unit?.currentVersion);
  const restore = useRestoreVersion(
    id,
    unit?.currentVersion,
    reloadAfterRestore,
  );

  if (noAnswer) {
    return (
      <PageError
        title="Error Loading Unit"
        message={noAnswer}
        backLink={listHref}
        backLabel="Back to My Units"
      />
    );
  }

  if (loading) {
    return <LoadingState fullPage message="Loading unit data..." />;
  }

  if (error || !unit) {
    return (
      <PageError
        title="Unit Not Found"
        message={error ?? NOT_IN_LIBRARY}
        backLink={listHref}
        backLabel="Back to My Units"
      />
    );
  }

  const { isOldVersion, oldVersion, shown } = viewed;
  const canRestore = !(
    isReadOnlyUnitDefinition(unit) || isReadOnlyUnitDefinition(unit.parsedData)
  );

  const unitName = `${unit.chassis} ${unit.variant}`;
  const role = shown && parseUnitFields(shown).role;

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'My Units', href: listHref },
    { label: unitName },
  ];

  return (
    <PageLayout
      title={unitName}
      subtitle={role ? `Role: ${role}` : undefined}
      headerContent={
        shown && (
          <div className="flex max-w-full flex-wrap items-start gap-2">
            <UnitComparisonLink
              source="custom"
              id={shown.id}
              version={shown.currentVersion}
            />
            {/* The editor opens the current version, so an old one has no button. */}
            {!isOldVersion && (
              <>
                <UnitDesignDownloads unit={unit} />
                <ShareDesignLink unit={unit} />
                <OpenDesignButton
                  source="custom"
                  id={shown.id}
                  family={shown.parsedData.family}
                  unitType={shown.unitType}
                />
              </>
            )}
          </div>
        )
      }
      backLink={listHref}
      backLabel="Back to My Units"
      breadcrumbs={breadcrumbs}
    >
      <VersionHistoryOutcome message={restore.outcome} />
      {isOldVersion && (
        <VersionHistoryViewNotice
          requested={String(router.query.version)}
          viewed={viewed}
          currentVersion={unit.currentVersion}
          currentHref={currentHref}
          onRestore={canRestore ? restore.ask : undefined}
        />
      )}
      {shown && (
        <>
          <UnitDetailFacts
            unit={savedUnitDetails(shown)}
            family={savedUnitFamily(shown)}
            badges={
              <WeightClassBadge weightClass={resolveWeightClass(shown)} />
            }
          >
            {!isOldVersion && (
              <SavedDesignEligibility
                designId={unit.id}
                version={unit.currentVersion}
                onReload={() => router.reload()}
                className="mb-6"
              />
            )}
          </UnitDetailFacts>
          <UnitInformationCard unit={shown} />
        </>
      )}
      <VersionHistory
        history={history.state}
        onRetry={history.retry}
        currentVersion={unit.currentVersion}
        viewingVersion={oldVersion}
        viewHref={(version) => `${currentHref}?version=${version}`}
        compareHref={(version) =>
          buildDesignCompareHref(
            { id: unit.id, version: unit.currentVersion },
            { kind: 'custom', id: unit.id, version },
          )
        }
        canRestore={canRestore}
        onRestore={restore.ask}
      />
      <VersionHistoryRestoreDialog
        restore={restore}
        currentVersion={unit.currentVersion}
      />
    </PageLayout>
  );
}
