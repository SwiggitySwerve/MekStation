/**
 * Canonical Unit Detail Page (Compendium Section)
 * Displays full details for a single canonical unit.
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { CompendiumLayout } from '@/components/compendium';
import { ArmorAllocationCard } from '@/components/compendium/units/ArmorAllocationCard';
import { UnitEquipmentCard } from '@/components/compendium/units/UnitEquipmentCard';
import {
  LoadingState,
  PageError,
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
import {
  enumWords,
  eraName,
  rulesLevelName,
} from '@/pages-modules/units/unitWords';
import { IUnitDetails, calculateTotalArmor } from '@/types/pages';
import { isUnitFamily } from '@/types/unit/UnitIndex';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

function unitDisplayName(unit: IUnitDetails): string {
  return (
    unit.name ||
    `${unit.chassis || ''} ${unit.model || unit.variant || ''}`.trim()
  );
}

const TECH_VARIANTS: Partial<Record<string, 'emerald' | 'violet'>> = {
  CLAN: 'emerald',
  MIXED: 'violet',
};

/** What stands under the name: badges, then era, year and rules level. */
function UnitFacts({
  unit,
}: {
  readonly unit: IUnitDetails;
}): React.ReactElement {
  return (
    <div className="-mt-3 mb-6 space-y-2">
      <div className="flex flex-wrap gap-2">
        <Badge variant="warning">{unit.tonnage} tons</Badge>
        {unit.techBase && (
          <Badge variant={TECH_VARIANTS[unit.techBase] ?? 'info'}>
            {enumWords(unit.techBase)}
          </Badge>
        )}
        {unit.unitType && <Badge variant="muted">{unit.unitType}</Badge>}
        {unit.configuration && (
          <Badge variant="muted">{unit.configuration}</Badge>
        )}
      </div>
      <div className="text-text-theme-secondary flex flex-wrap gap-x-4 text-sm">
        {unit.era && <span>Era: {eraName(unit.era)}</span>}
        {unit.year && <span>Year: {unit.year}</span>}
        {unit.rulesLevel && (
          <span>Rules: {enumWords(rulesLevelName(unit.rulesLevel))}</span>
        )}
      </div>
    </div>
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
                value={enumWords(unit.movement.jumpJetType)}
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
                {enumWords(enhancement)}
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
            <StatRow
              label="Engine"
              value={enumWords(unit.engine.type)}
              mono={false}
            />
            <StatRow label="Rating" value={unit.engine.rating} />
          </>
        )}
        {unit.gyro && (
          <StatRow
            label="Gyro"
            value={enumWords(unit.gyro.type)}
            mono={false}
          />
        )}
        {unit.cockpit && (
          <StatRow
            label="Cockpit"
            value={enumWords(unit.cockpit)}
            mono={false}
          />
        )}
        {unit.structure && (
          <StatRow
            label="Structure"
            value={enumWords(unit.structure.type)}
            mono={false}
          />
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
            <StatRow
              label="Type"
              value={enumWords(unit.heatSinks.type)}
              mono={false}
            />
          </>
        )}
        {unit.armor && (
          <>
            <StatRow
              label="Armor Type"
              value={enumWords(unit.armor.type)}
              mono={false}
            />
            <StatRow label="Total Armor" value={`${totalArmor} pts`} />
          </>
        )}
      </StatList>
    </CardSection>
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
      <UnitFacts unit={unit} />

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

      <UnitEquipmentCard unit={unit} />

      <UnitQuirkSummary quirks={unit.quirks} weaponQuirks={unit.weaponQuirks} />
    </CompendiumLayout>
  );
}
