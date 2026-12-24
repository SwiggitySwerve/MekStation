/**
 * Canonical Unit Detail Page (Compendium Section)
 * Displays full details for a single canonical unit.
 */
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { CompendiumLayout } from '@/components/compendium';
import { ArmorAllocationCard } from '@/components/compendium/units/ArmorAllocationCard';
import {
  LoadingState,
  PageError,
  Card,
  CardSection,
  Badge,
  StatRow,
  StatList,
  StatGrid,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import {
  getCompendiumDetailPresentation,
  type IDetailMovementStat,
} from '@/pages-modules/units/compendiumDetail.presentation';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { getUnitEra } from '@/types/enums/Era';
import { IUnitDetails, calculateTotalArmor } from '@/types/pages';
import { isLookUpOnlyFamily, isUnitFamily } from '@/types/unit/UnitIndex';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

// Loaded only for these families: it names the guns from the equipment catalog.
const LookUpUnitPage = dynamic(
  () => import('@/pages-modules/units/LookUpUnitPage'),
  { loading: () => <LoadingState fullPage message="Loading unit data..." /> },
);

function unitDisplayName(unit: IUnitDetails): string {
  return (
    unit.name ||
    `${unit.chassis || ''} ${unit.model || unit.variant || ''}`.trim()
  );
}

function UnitHeaderCard({
  unit,
  displayName,
}: {
  readonly unit: IUnitDetails;
  readonly displayName: string;
}): React.ReactElement {
  const era = getUnitEra(unit.year, unit.era);
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-text-theme-primary mb-2 text-3xl font-bold">
            {displayName}
          </h1>
          <div className="flex flex-wrap gap-3 text-sm">
            <Badge variant="warning">{unit.tonnage} tons</Badge>
            {unit.techBase && (
              <Badge variant="info">{unit.techBase.replace(/_/g, ' ')}</Badge>
            )}
            {unit.unitType && <Badge variant="muted">{unit.unitType}</Badge>}
            {unit.configuration && (
              <Badge variant="muted">{unit.configuration}</Badge>
            )}
          </div>
        </div>
        <div className="text-text-theme-secondary text-right text-sm">
          {era && <div>Era: {era.replace(/_/g, ' ')}</div>}
          {unit.year && <div>Year: {unit.year}</div>}
          {unit.rulesLevel && (
            <div>Rules: {unit.rulesLevel.replace(/_/g, ' ')}</div>
          )}
        </div>
      </div>
    </Card>
  );
}

function MovementCard({
  unit,
  stats,
}: {
  readonly unit: IUnitDetails;
  readonly stats?: readonly IDetailMovementStat[];
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Movement"
      icon={<AppIcon name="movement" />}
      titleColor="amber"
    >
      {stats?.length === 0 && (
        <p className="text-text-theme-secondary text-sm">Not Yet Available</p>
      )}
      <StatList>
        {stats ? (
          stats.map(({ label, value }) => (
            <StatRow key={label} label={label} value={value ?? '—'} />
          ))
        ) : (
          <>
            <StatRow label="Walk MP" value={unit.movement?.walk || '—'} />
            <StatRow
              label="Run MP"
              value={
                unit.movement?.walk
                  ? calculateRunMP(unit.movement.walk, unit.armor?.type)
                  : '—'
              }
            />
            <StatRow label="Jump MP" value={unit.movement?.jump || 0} />
            {unit.movement?.jumpJetType && (
              <StatRow
                label="Jump Jets"
                value={unit.movement.jumpJetType}
                mono={false}
              />
            )}
          </>
        )}
      </StatList>
      {unit.movement?.enhancements && unit.movement.enhancements.length > 0 && (
        <div className="border-border-theme mt-3 border-t pt-3">
          <span className="text-text-theme-secondary text-sm">
            Enhancements:
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            {unit.movement.enhancements.map((enhancement, index) => (
              <Badge key={index} variant="success" size="sm">
                {enhancement}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </CardSection>
  );
}

function CoreSystemsCard({
  unit,
  structuralIntegrity,
}: {
  readonly unit: IUnitDetails;
  readonly structuralIntegrity?: number;
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Core Systems"
      icon={<AppIcon name="engine" />}
      titleColor="cyan"
    >
      <StatList>
        {structuralIntegrity !== undefined && (
          <StatRow label="SI" value={structuralIntegrity} />
        )}
        {unit.engine && (
          <>
            <StatRow label="Engine" value={unit.engine.type} mono={false} />
            <StatRow label="Rating" value={unit.engine.rating} />
          </>
        )}
        {unit.gyro && (
          <StatRow label="Gyro" value={unit.gyro.type} mono={false} />
        )}
        {unit.cockpit && (
          <StatRow label="Cockpit" value={unit.cockpit} mono={false} />
        )}
        {unit.structure && (
          <StatRow label="Structure" value={unit.structure.type} mono={false} />
        )}
      </StatList>
    </CardSection>
  );
}

function HeatArmorCard({
  unit,
  totalArmor,
}: {
  readonly unit: IUnitDetails;
  readonly totalArmor: number;
}): React.ReactElement {
  return (
    <CardSection
      asCard
      title="Heat & Armor"
      icon={<AppIcon name="flame" />}
      titleColor="rose"
    >
      <StatList>
        {unit.heatSinks && (
          <>
            <StatRow label="Heat Sinks" value={unit.heatSinks.count} />
            <StatRow label="Type" value={unit.heatSinks.type} mono={false} />
          </>
        )}
        {unit.armor && (
          <>
            <StatRow label="Armor Type" value={unit.armor.type} mono={false} />
            <StatRow label="Total Armor" value={`${totalArmor} pts`} />
          </>
        )}
      </StatList>
    </CardSection>
  );
}

function EquipmentCard({
  unit,
}: {
  readonly unit: IUnitDetails;
}): React.ReactElement | null {
  if (!unit.equipment || unit.equipment.length === 0) return null;

  return (
    <Card variant="dark" className="mb-6 overflow-hidden">
      <CardSection title="Equipment" />
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-surface-base/50">
            <tr className="text-text-theme-secondary text-left text-sm uppercase">
              <th className="px-4 py-3">Equipment</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-border-theme/50 divide-y">
            {unit.equipment.map((eq, index) => (
              <tr key={index} className="hover:bg-surface-raised/20">
                <td className="text-text-theme-primary px-4 py-3">{eq.id}</td>
                <td className="text-text-theme-primary px-4 py-3">
                  {eq.location}
                </td>
                <td className="text-text-theme-secondary px-4 py-3 text-sm">
                  {eq.isRearMounted && (
                    <Badge variant="warning" size="sm">
                      Rear
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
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
  const { armor, movementStats, structuralIntegrity } =
    getCompendiumDetailPresentation(unit, family);
  const totalArmor = calculateTotalArmor(armor);

  return (
    <CompendiumLayout
      title={displayName}
      subtitle={`${unit.tonnage} tons • ${unit.techBase?.replace(/_/g, ' ') || 'Unknown Tech'}`}
      breadcrumbs={[{ label: 'Units', href: listHref }, { label: displayName }]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2 sm:max-w-sm sm:justify-end">
          <OpenDesignButton
            key={`${family}:${unit.id}`}
            source="canonical"
            id={unit.id}
            family={family}
            unitType={unit.unitType}
          />
          <UnitComparisonLink source="canonical" id={unit.id} family={family} />
        </div>
      }
    >
      <UnitHeaderCard unit={unit} displayName={displayName} />

      {/* Stats Grid */}
      <StatGrid cols={3} className="mb-6">
        <MovementCard unit={unit} stats={movementStats} />

        <CoreSystemsCard
          unit={unit}
          structuralIntegrity={structuralIntegrity}
        />

        <HeatArmorCard unit={unit} totalArmor={totalArmor} />
      </StatGrid>

      <ArmorAllocationCard armor={armor} />

      <EquipmentCard unit={unit} />

      <UnitQuirkSummary quirks={unit.quirks} weaponQuirks={unit.weaponQuirks} />
    </CompendiumLayout>
  );
}
