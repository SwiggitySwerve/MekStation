import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';

import type { UnitData } from '@/pages-modules/units/detail.types';

import {
  Badge,
  Button,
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
import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import { getUnitTypeDisplay } from '@/pages-modules/units/detail.constants';
import {
  CubeIcon,
  EditIcon,
  FlameIcon,
  ShieldIcon,
  SpeedIcon,
} from '@/pages-modules/units/detail.icons';
import {
  parseUnitFields,
  resolveWeightClass,
  type IParsedUnitFields,
} from '@/pages-modules/units/detail.parse';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { isReadOnlyUnitDefinition } from '@/services/units/unitLoaderService/definitionTypes';

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

function UnitHeaderActions({ unit }: { readonly unit: UnitData }) {
  const typeDisplay = getUnitTypeDisplay(unit.unitType);
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  // Leaving the page while the loader chunk downloads must not open a tab.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const readOnly = isReadOnlyUnitDefinition({
    family: unit.parsedData.family,
    unitType: unit.unitType,
  });
  // Edit and Open read-only share the library load; the entry must still be
  // the family this page offered, so Edit never opens a read-only record.
  const openFromLibrary = () => {
    setOpenError(null);
    setOpening(true);
    void customUnitApiService
      .list()
      .then(async (entries) => {
        const entry = entries.find((entry) => entry.id === unit.id);
        if (!entry || isReadOnlyUnitDefinition(entry) !== readOnly)
          throw new Error('The saved unit is no longer in the library.');
        const [{ loadUnitIntoTab }, { useTabManagerStore }] = await Promise.all(
          [
            import('@/components/customizer/tabs/useMultiUnitTabsController.helpers'),
            import('@/stores/useTabManagerStore'),
          ],
        );
        return loadUnitIntoTab({
          unit: mapCustomUnitIndexEntry(entry),
          source: 'custom',
          createTab: useTabManagerStore.getState().createTab,
          navigateToTab: (tabId) => {
            void router.push(`/customizer/${tabId}/overview`);
          },
          setIsLoadDialogOpen: () => undefined,
          setIsLoadingUnit: setOpening,
          isCurrent: () => mounted.current,
          showToast: (config) => {
            if (config.variant === 'error') setOpenError(config.message);
          },
        });
      })
      .catch(() => {
        setOpenError(
          'Could not open this unit from the library. Reload the page and try again.',
        );
        setOpening(false);
      });
  };

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={typeDisplay.badgeVariant as BadgeVariant}>
          {typeDisplay.label}
        </Badge>
        <TechBaseBadge techBase={unit.techBase} />
        <WeightClassBadge weightClass={resolveWeightClass(unit)} />
        <Badge variant="muted">{unit.rulesLevel.replace(/_/g, ' ')}</Badge>
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={opening}
        aria-busy={opening}
        onClick={openFromLibrary}
      >
        {opening ? (
          'Opening…'
        ) : readOnly ? (
          'Open read-only'
        ) : (
          <>
            <EditIcon className="mr-1 h-4 w-4" />
            Edit
          </>
        )}
      </Button>
      {openError && (
        <p role="alert" className="text-warning w-full">
          {openError}
        </p>
      )}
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

  const [unit, setUnit] = useState<UnitData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || typeof id !== 'string') return;

    async function fetchUnit() {
      try {
        const response = await fetch(
          `/api/units/custom/${encodeURIComponent(id as string)}`,
        );
        const data = (await response.json()) as UnitData & { error?: string };

        if (response.ok && data.chassis) {
          // A saved support vehicle without a known motion type has no class
          // (the owner throws, 3.2.9): the catch below shows the error state.
          resolveWeightClass(data);
          setUnit(data);
        } else {
          setError(data.error || 'Unit not found');
        }
      } catch {
        setError('Failed to load unit');
      } finally {
        setLoading(false);
      }
    }

    fetchUnit();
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
        role ? `Role: ${role}` : `${unit.tonnage} tons • ${unit.techBase}`
      }
      backLink="/units"
      backLabel="Back to Custom Units"
      breadcrumbs={breadcrumbs}
    >
      <UnitHeaderActions unit={unit} />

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
        badgeVariant="violet"
        className="mb-6"
      />
      <UnitInformationCard unit={unit} />
    </PageLayout>
  );
}
