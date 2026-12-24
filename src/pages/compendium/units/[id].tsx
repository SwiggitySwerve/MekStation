/**
 * Canonical Unit Detail Page (Compendium Section)
 * Displays full details for a single canonical unit.
 */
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
import { SvgIcon } from '@/components/ui/SvgIcon';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import {
  getCompendiumDetailPresentation,
  type IDetailMovementStat,
} from '@/pages-modules/units/compendiumDetail.presentation';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { IUnitDetails, calculateTotalArmor } from '@/types/pages';
import { isUnitFamily } from '@/types/unit/UnitIndex';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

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
          {unit.era && <div>Era: {unit.era.replace(/_/g, ' ')}</div>}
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
      icon={<MovementIcon />}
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
      icon={<GearIcon />}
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
      icon={<FlameIcon />}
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

// Icon Components
function MovementIcon() {
  return (
    <SvgIcon
      size="control"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className="h-5 w-5"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z"
      />
    </SvgIcon>
  );
}

function GearIcon() {
  return (
    <SvgIcon
      size="control"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className="h-5 w-5"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z"
      />
    </SvgIcon>
  );
}

function FlameIcon() {
  return (
    <SvgIcon
      size="control"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      className="h-5 w-5"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.048 8.287 8.287 0 009 9.6a8.983 8.983 0 013.361-6.867 8.21 8.21 0 003 2.48z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 18a3.75 3.75 0 00.495-7.467 5.99 5.99 0 00-1.925 3.546 5.974 5.974 0 01-2.133-1A3.75 3.75 0 0012 18z"
      />
    </SvgIcon>
  );
}
