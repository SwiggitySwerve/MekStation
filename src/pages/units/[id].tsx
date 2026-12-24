import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import type { UnitData } from '@/pages-modules/units/detail.types';

import {
  Badge,
  Card,
  CardSection,
  PageError,
  PageLayout,
  PageLoading,
  StatCard,
  StatGrid,
  StatList,
  StatRow,
  TechBaseBadge,
  WeightClassBadge,
} from '@/components/ui';
import { SavedDesignEligibility } from '@/components/units/SavedDesignEligibility';
import { UnitDesignDownloads } from '@/components/units/UnitDesignDownloads';
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { getUnitTypeDisplay } from '@/pages-modules/units/detail.constants';
import {
  CubeIcon,
  FlameIcon,
  ShieldIcon,
  SpeedIcon,
} from '@/pages-modules/units/detail.icons';
import {
  parseUnitFields,
  resolveWeightClass,
  type IParsedUnitFields,
} from '@/pages-modules/units/detail.parse';
import { OpenDesignButton } from '@/pages-modules/units/OpenDesignButton';
import { UnitComparisonLink } from '@/pages-modules/units/UnitComparisonLink';
import { unitTechFields, unitTechLabel } from '@/utils/unit/unitTechLabel';

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

function UnitHeaderActions({ unit }: { readonly unit: UnitData }) {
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
        <OpenDesignButton
          source="custom"
          id={unit.id}
          family={unit.parsedData.family}
          unitType={unit.unitType}
        />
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
    <StatCard title="Physical Properties" icon={<CubeIcon />} variant="emerald">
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
    </StatCard>
  );
}

function MovementCard({
  movement,
}: {
  readonly movement?: IParsedUnitFields['movement'];
}) {
  return (
    <StatCard title="Movement" icon={<SpeedIcon />} variant="cyan">
      <StatList>
        {movement?.walkMP !== undefined && (
          <StatRow label="Walk MP" value={movement.walkMP} highlight />
        )}
        {movement?.runMP !== undefined && (
          <StatRow label="Run MP" value={movement.runMP} />
        )}
        {movement?.jumpMP !== undefined && movement.jumpMP > 0 && (
          <StatRow label="Jump MP" value={movement.jumpMP} />
        )}
      </StatList>
    </StatCard>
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
    <StatCard title="Armor" icon={<ShieldIcon />} variant="rose">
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
    </StatCard>
  );
}

function HeatManagementCard({
  heatSinks,
}: {
  readonly heatSinks?: IParsedUnitFields['heatSinks'];
}) {
  if (!heatSinks) return null;

  return (
    <StatCard title="Heat Management" icon={<FlameIcon />} variant="amber">
      <StatList>
        {heatSinks.total !== undefined && (
          <StatRow label="Heat Sinks" value={heatSinks.total} highlight />
        )}
        {heatSinks.type && (
          <StatRow label="Type" value={heatSinks.type.replace(/_/g, ' ')} />
        )}
      </StatList>
    </StatCard>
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
        <StatRow label="Era" value={unit.era} />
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
    return <PageLoading message="Loading unit data..." />;
  return <SavedUnitDetail key={id} id={id} />;
}

function SavedUnitDetail({ id }: { readonly id: string }): React.ReactElement {
  const router = useRouter();
  const [unit, setUnit] = useState<UnitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchUnit() {
      try {
        const response = await fetch(
          `/api/units/custom/${encodeURIComponent(id)}`,
          { signal: controller.signal },
        );
        const data = (await response.json()) as UnitData & { error?: string };

        if (controller.signal.aborted) return;
        if (response.ok && data.chassis && data.id === id) {
          // A saved support vehicle without a known motion type has no class
          // (the owner throws, 3.2.9): the catch below shows the error state.
          resolveWeightClass(data);
          setUnit(data);
        } else {
          setError(data.error || 'Unit not found');
        }
      } catch {
        if (!controller.signal.aborted) setError('Failed to load unit');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void fetchUnit();
    return () => controller.abort();
  }, [id]);

  if (loading) {
    return <PageLoading message="Loading unit data..." />;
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

  const unitName = `${unit.chassis} ${unit.variant}`;
  const {
    engine,
    movement,
    armor,
    totalArmor,
    equipment,
    heatSinks,
    structure,
    quirks,
    weaponQuirks,
    role,
  } = parseUnitFields(unit);

  const breadcrumbs = [
    { label: 'Home', href: '/' },
    { label: 'Units', href: '/units' },
    { label: unitName },
  ];

  return (
    <PageLayout
      title={unitName}
      subtitle={
        role
          ? `Role: ${role}`
          : `${unit.tonnage} tons • ${unitTechLabel(unitTechFields(unit.techBase))}`
      }
      backLink="/units"
      backLabel="Back to Custom Units"
      breadcrumbs={breadcrumbs}
    >
      <UnitHeaderActions unit={unit} />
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

      <StatGrid cols={2} className="mb-6">
        <PhysicalPropertiesCard
          unit={unit}
          structure={structure}
          engine={engine}
        />
        <MovementCard movement={movement} />
      </StatGrid>

      <StatGrid cols={2} className="mb-6">
        <ArmorCard armor={armor} totalArmor={totalArmor} />
        <HeatManagementCard heatSinks={heatSinks} />
      </StatGrid>

      <EquipmentCard equipment={equipment} />
      <UnitQuirkSummary
        quirks={quirks}
        weaponQuirks={weaponQuirks}
        className="mb-6"
      />
      <UnitInformationCard unit={unit} />
    </PageLayout>
  );
}
