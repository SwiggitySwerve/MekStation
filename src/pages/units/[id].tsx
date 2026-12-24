import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type { UnitData } from '@/pages-modules/units/detail.types';

import {
  Badge,
  Card,
  CardSection,
  PageError,
  PageLayout,
  LoadingState,
  StatGrid,
  StatList,
  StatRow,
  TechBaseBadge,
  WeightClassBadge,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { SavedDesignEligibility } from '@/components/units/SavedDesignEligibility';
import { UnitDesignDownloads } from '@/components/units/UnitDesignDownloads';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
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
import { buildDesignCompareHref } from '@/pages-modules/compare/designCompareRoute';
import { getUnitTypeDisplay } from '@/pages-modules/units/detail.constants';
import {
  parseUnitFields,
  resolveWeightClass,
  type IParsedUnitFields,
} from '@/pages-modules/units/detail.parse';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { isReadOnlyUnitDefinition } from '@/services/units/unitLoaderService/definitionTypes';
import { getUnitEra } from '@/types/enums/Era';
import { unitTechFields, unitTechLabel } from '@/utils/unit/unitTechLabel';

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

function UnitHeaderActions({
  unit,
  isOldVersion,
}: {
  readonly unit: UnitData;
  readonly isOldVersion: boolean;
}) {
  const typeDisplay = getUnitTypeDisplay(unit.unitType);

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={typeDisplay.badgeVariant as BadgeVariant}>
          {typeDisplay.label}
        </Badge>
        <TechBaseBadge {...unitTechFields(unit.techBase)} />
        <WeightClassBadge weightClass={resolveWeightClass(unit)} />
        <Badge variant="muted">{unit.rulesLevel.replace(/_/g, ' ')}</Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* The editor opens the current version, so an old one has no button. */}
        {!isOldVersion && (
          <OpenDesignButton
            source="custom"
            id={unit.id}
            family={unit.parsedData.family}
            unitType={unit.unitType}
          />
        )}
        <UnitComparisonLink
          source="custom"
          id={unit.id}
          version={unit.currentVersion}
        />
      </div>
    </div>
  );
}

function PhysicalPropertiesCard({
  unit,
  structure,
  engine,
}: {
  readonly unit: UnitData;
  readonly structure?: IParsedUnitFields['structure'];
  readonly engine?: IParsedUnitFields['engine'];
}) {
  return (
    <CardSection
      asCard
      title="Physical Properties"
      icon={<AppIcon name="weight" />}
      titleColor="emerald"
    >
      <StatList>
        <StatRow label="Tonnage" value={`${unit.tonnage} tons`} highlight />
        <StatRow label="Weight Class" value={resolveWeightClass(unit)} />
        {structure?.type && (
          <StatRow
            label="Internal Structure"
            value={structure.type.replace(/_/g, ' ')}
          />
        )}
        {engine?.type && (
          <StatRow label="Engine Type" value={engine.type.replace(/_/g, ' ')} />
        )}
        {engine?.rating && (
          <StatRow label="Engine Rating" value={engine.rating} />
        )}
      </StatList>
    </CardSection>
  );
}

function MovementCard({
  movement,
}: {
  readonly movement?: IParsedUnitFields['movement'];
}) {
  return (
    <CardSection
      asCard
      title="Movement"
      icon={<AppIcon name="movement" />}
      titleColor="cyan"
    >
      <StatList>
        {movement?.walkMP !== undefined && (
          <StatRow label="Walk MP" value={movement.walkMP} highlight />
        )}
        {movement?.runMP !== undefined && (
          <StatRow label="Run MP" value={movement.runMP} />
        )}
        {movement?.cruiseMP !== undefined && (
          <StatRow label="Cruise MP" value={movement.cruiseMP} highlight />
        )}
        {movement?.flankMP !== undefined && (
          <StatRow label="Flank MP" value={movement.flankMP} />
        )}
        {movement?.jumpMP !== undefined && movement.jumpMP > 0 && (
          <StatRow label="Jump MP" value={movement.jumpMP} />
        )}
      </StatList>
    </CardSection>
  );
}

function ArmorCard({
  armor,
  totalArmor,
}: {
  readonly armor?: IParsedUnitFields['armor'];
  readonly totalArmor?: IParsedUnitFields['totalArmor'];
}) {
  return (
    <CardSection
      asCard
      title="Armor"
      icon={<AppIcon name="shield" />}
      titleColor="rose"
    >
      <StatList>
        {totalArmor !== undefined && (
          <StatRow label="Total Armor" value={totalArmor} highlight />
        )}
        {armor &&
          Object.entries(armor).map(([location, points]) => (
            <StatRow
              key={location}
              label={location.replace(/_/g, ' ')}
              value={points}
            />
          ))}
      </StatList>
    </CardSection>
  );
}

function HeatManagementCard({
  heatSinks,
}: {
  readonly heatSinks?: IParsedUnitFields['heatSinks'];
}) {
  if (!heatSinks) return null;

  return (
    <CardSection
      asCard
      title="Heat Management"
      icon={<AppIcon name="flame" />}
      titleColor="amber"
    >
      <StatList>
        {heatSinks.total !== undefined && (
          <StatRow label="Heat Sinks" value={heatSinks.total} highlight />
        )}
        {heatSinks.type && (
          <StatRow label="Type" value={heatSinks.type.replace(/_/g, ' ')} />
        )}
      </StatList>
    </CardSection>
  );
}

function EquipmentCard({
  equipment,
}: {
  readonly equipment?: IParsedUnitFields['equipment'];
}) {
  if (!equipment || equipment.length === 0) return null;

  return (
    <Card variant="dark" className="mb-6">
      <CardSection title="Mounted Equipment" />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-border-theme-subtle/50 border-b">
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold uppercase">
                Equipment
              </th>
              <th className="text-text-theme-secondary px-3 py-2 text-left text-xs font-semibold uppercase">
                Location
              </th>
            </tr>
          </thead>
          <tbody className="divide-border-theme-subtle/30 divide-y">
            {equipment.map((eq, index) => (
              <tr key={index} className="hover:bg-surface-raised/10">
                <td className="text-text-theme-primary px-3 py-2">{eq.name}</td>
                <td className="text-text-theme-secondary px-3 py-2">
                  {eq.location?.replace(/_/g, ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function UnitInformationCard({ unit }: { readonly unit: UnitData }) {
  return (
    <Card variant="dark">
      <CardSection title="Unit Information" />
      <StatList>
        <StatRow
          label="Era"
          value={getUnitEra(unit.parsedData.year, unit.era)}
        />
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

/** The library's current record for `id`, or the reason the page shows. */
async function loadSavedUnit(
  id: string,
  signal?: AbortSignal,
): Promise<UnitData | string> {
  const response = await fetch(`/api/units/custom/${encodeURIComponent(id)}`, {
    signal,
  });
  const data = (await response.json()) as UnitData & { error?: string };
  if (!response.ok || !data.chassis || data.id !== id) {
    return data.error || 'Unit not found';
  }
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
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();

    loadSavedUnit(id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (typeof result === 'string') setError(result);
        else setUnit(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Failed to load unit');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [id]);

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

  if (loading) {
    return <LoadingState fullPage message="Loading unit data..." />;
  }

  if (error || !unit) {
    return (
      <PageError
        title="Unit Not Found"
        message={error || 'The requested unit could not be found.'}
        backLink="/units"
        backLabel="Back to Custom Units"
      />
    );
  }

  const { isOldVersion, oldVersion, shown } = viewed;
  const canRestore = !(
    isReadOnlyUnitDefinition(unit) || isReadOnlyUnitDefinition(unit.parsedData)
  );

  const unitName = `${unit.chassis} ${unit.variant}`;
  const fields = shown ? parseUnitFields(shown) : undefined;

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'Units', href: '/units' },
    { label: unitName },
  ];

  return (
    <PageLayout
      title={unitName}
      subtitle={
        fields?.role
          ? `Role: ${fields.role}`
          : shown
            ? `${shown.tonnage} tons • ${unitTechLabel(unitTechFields(shown.techBase))}`
            : undefined
      }
      backLink="/units"
      backLabel="Back to Custom Units"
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
      {shown && fields && (
        <>
          <UnitHeaderActions unit={shown} isOldVersion={isOldVersion} />
          {!isOldVersion && (
            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <SavedDesignEligibility
                designId={unit.id}
                version={unit.currentVersion}
                onReload={() => router.reload()}
              />
              <Card variant="dark">
                <CardSection title="Design file" />
                <UnitDesignDownloads unit={unit} />
              </Card>
            </div>
          )}

          <StatGrid cols={2} className="mb-6">
            <PhysicalPropertiesCard
              unit={shown}
              structure={fields.structure}
              engine={fields.engine}
            />
            <MovementCard movement={fields.movement} />
          </StatGrid>

          <StatGrid cols={2} className="mb-6">
            <ArmorCard armor={fields.armor} totalArmor={fields.totalArmor} />
            <HeatManagementCard heatSinks={fields.heatSinks} />
          </StatGrid>

          <EquipmentCard equipment={fields.equipment} />
          <UnitQuirkSummary
            quirks={fields.quirks}
            weaponQuirks={fields.weaponQuirks}
            className="mb-6"
          />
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
