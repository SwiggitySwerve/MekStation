/**
 * Mech Bay
 *
 * The roster-wide unit-status grid (CP2a — `add-campaign-bay-ui`,
 * design D2). One row per roster unit showing damage state (readiness),
 * repair-ticket count, and combat-readiness, with a drill-down link to
 * that unit's Repair Bay detail.
 *
 * The Mech Bay owns NO mutation — it is the post-battle hub. It reads the
 * roster projection (`IRosterUnitProjection`, which carries the derived
 * `readiness`) and the repair-bay ticket list.
 *
 * @module components/campaign/bays/MechBay
 */

import Link from 'next/link';
import React from 'react';

import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { IRepairBayItem } from '@/types/campaign/CampaignInventory';
import type { IUnitMaintenance } from '@/types/campaign/quality/IUnitQuality';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  readinessStatusVariant,
  UnitReadinessReasons,
} from '@/components/campaign/missionLaunchReadinessPanel';
import { readinessVariant } from '@/components/campaign/RosterStateCards';
import { RollText } from '@/components/gameplay/RollText';
import { Badge, Button, buttonClasses, EmptyState } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { maintenanceDamageText } from '@/lib/campaign/maintenance/maintenanceDamageText';
import {
  maintenanceDamagesOf,
  NEW_UNIT_MAINTENANCE,
} from '@/types/campaign/quality/IUnitQuality';
import {
  getQualityDisplayName,
  getQualityLetter,
} from '@/types/campaign/quality/PartQuality';
import { isVehicleReference } from '@/types/unit/UnitIndex';

// =============================================================================
// Row
// =============================================================================

interface MechBayRowProps {
  /** The roster-unit projection for this row. */
  readonly unit: IRosterUnitProjection;
  /** Optional active mission readiness projection for this row. */
  readonly readiness?: IMissionReadinessUnitProjection;
  /** Count of repair-bay tickets targeting this unit. */
  readonly ticketCount: number;
  readonly ammoTicketCount: number;
  readonly unitTonnage?: number;
  readonly unitBattleValue?: number;
  readonly unresolvedSource?: boolean;
  readonly customBvAvailable?: boolean;
  /** How well the unit is kept; absent while the campaign checks no maintenance. */
  readonly maintenance?: IUnitMaintenance;
  /** The campaign shows quality letters turned around. */
  readonly qualityNamesReversed?: boolean;
  /** Campaign id — used to build the Repair Bay drill-down link. */
  readonly campaignId: string;
  /**
   * Open the refit launch flow for this unit (CP3 — design D6). When
   * omitted, the Refit affordance is hidden.
   */
  readonly onLaunchRefit?: (unitId: string) => void;
}

function maintenanceText(kept: IUnitMaintenance, reversed?: boolean): string {
  const rugged = kept.cycleLength
    ? ` Rugged: checked every ${kept.cycleLength} days.`
    : '';
  const quality = `Quality: ${getQualityDisplayName(kept.quality, reversed)}.${rugged}`;
  const check = kept.lastCheck;
  if (!check) return `${quality} Not checked yet.`;
  const quirks = check.quirks ? ` Quirks: ${check.quirks.join(', ')}.` : '';
  const outcome =
    kept.quality === check.qualityBefore
      ? 'no change'
      : `was ${getQualityLetter(check.qualityBefore, reversed)}`;
  const damages = maintenanceDamagesOf(check);
  const damage = damages.length
    ? `, ${maintenanceDamageText(damages, unitLocationDisplayLabel)}`
    : '';
  return `${quality} Last check ${check.date}: rolled ${check.roll} against ${check.targetNumber}, ${outcome}${damage}${check.maintained ? '' : ', no technician had time'}.${quirks}`;
}

/**
 * One Mech Bay grid row. Shows the unit's damage state and repair-ticket
 * count, drills into the unit's Repair Bay detail, and (CP3) opens the
 * refit launch flow.
 */
function MechBayRow({
  unit,
  readiness,
  ticketCount,
  ammoTicketCount,
  unitTonnage,
  unitBattleValue,
  unresolvedSource = false,
  customBvAvailable = false,
  maintenance,
  qualityNamesReversed,
  campaignId,
  onLaunchRefit,
}: MechBayRowProps): React.ReactElement {
  const fixAction = readiness?.reasons.find((reason) => reason.actionHref);
  const customSource = unit.unitSource === 'custom' || unresolvedSource;
  const bvLabel = customSource
    ? customBvAvailable && unitBattleValue
      ? `${unitBattleValue.toLocaleString()} (available)`
      : 'unavailable'
    : unitBattleValue
      ? unitBattleValue.toLocaleString()
      : 'not cataloged';
  // One badge when the roster state and the mission check agree on "fine".
  const fine = readiness?.status === 'eligible' && unit.readiness === 'Ready';
  const blocking = readiness?.blockingRepairTicketCount ?? 0;
  return (
    <CampaignRow
      data-testid={`mech-bay-row-${unit.unitId}`}
      title={
        <span
          data-unit-ref={unit.unitRef}
          data-unit-source={String(unit.unitSource ?? 'canonical')}
        >
          {unit.unitName}
        </span>
      }
      facts={
        <>
          {unit.chassisVariant !== unit.unitName && (
            <span className="font-mono">{unit.chassisVariant}</span>
          )}
          <CampaignFact
            icon="pilot"
            word="Pilot"
            data-testid={`mech-bay-pilot-${unit.unitId}`}
          >
            {readiness?.pilotName ?? unit.pilotId ?? 'Unassigned'}
          </CampaignFact>
          <span
            className="flex flex-wrap items-center gap-x-4"
            data-testid={`mech-bay-loadout-${unit.unitId}`}
          >
            <CampaignFact icon="weight" word="Weight">
              {unitTonnage ? `${unitTonnage} tons` : 'not cataloged'}
            </CampaignFact>
            <span>BV: {bvLabel}</span>
            {ammoTicketCount > 0 && (
              <CampaignFact icon="bomb" word="Supply">
                {ammoTicketCount} ammo ticket{ammoTicketCount === 1 ? '' : 's'}
              </CampaignFact>
            )}
          </span>
          {ticketCount > 0 && (
            <CampaignFact
              icon="equipment"
              word="Repairs"
              data-testid={`mech-bay-ticket-count-${unit.unitId}`}
            >
              {ticketCount} {ticketCount === 1 ? 'ticket' : 'tickets'}
            </CampaignFact>
          )}
        </>
      }
      actions={
        <>
          {unresolvedSource ? (
            <Badge
              variant="rose"
              data-testid={`mech-bay-unresolved-${unit.unitId}`}
            >
              Unresolved Source
            </Badge>
          ) : null}
          <Badge variant={readinessVariant(unit.readiness)}>
            {unit.readiness}
          </Badge>
          {readiness && !fine ? (
            <Badge
              variant={readinessStatusVariant(readiness.status)}
              size="sm"
              className="capitalize"
              data-testid={`mech-bay-readiness-status-${unit.unitId}`}
            >
              {readiness.status}
            </Badge>
          ) : null}
          {/* The refit editor opens BattleMechs only. */}
          {onLaunchRefit && !isVehicleReference(unit.unitRef) ? (
            <Button
              variant="secondary"
              onClick={() => onLaunchRefit(unit.unitId)}
              data-testid={`mech-bay-refit-${unit.unitId}`}
            >
              Refit
            </Button>
          ) : null}
          <Link
            prefetch={false}
            href={`/gameplay/campaigns/${campaignId}/repair-bay?unit=${encodeURIComponent(unit.unitId)}`}
            className={buttonClasses('secondary')}
            data-testid={`mech-bay-drilldown-${unit.unitId}`}
          >
            Repair Detail <AppIcon name="arrow-right" size="inline" />
          </Link>
        </>
      }
    >
      {maintenance ? (
        <p
          className="text-text-theme-secondary mt-1 text-xs"
          data-testid={`mech-bay-maintenance-${unit.unitId}`}
        >
          <RollText text={maintenanceText(maintenance, qualityNamesReversed)} />
        </p>
      ) : null}
      {readiness && (readiness.reasons.length > 0 || blocking > 0) ? (
        <div
          className="mt-1"
          data-testid={`mech-bay-eligibility-${unit.unitId}`}
        >
          {blocking > 0 && (
            <p className="text-text-theme-secondary text-xs">
              {blocking} blocking {blocking === 1 ? 'repair' : 'repairs'}
            </p>
          )}
          <UnitReadinessReasons
            unitId={unit.unitId}
            reasons={readiness.reasons}
            actionTestId={(reason) =>
              reason === fixAction
                ? `mech-bay-fix-${unit.unitId}`
                : `mech-bay-fix-${unit.unitId}-${reason.code}`
            }
          />
        </div>
      ) : null}
    </CampaignRow>
  );
}

// =============================================================================
// Grid
// =============================================================================

export interface MechBayProps {
  /** Roster-unit projections (typically `useCampaignRosterStore.units`). */
  readonly units: readonly IRosterUnitProjection[];
  /** Optional active mission readiness projection keyed by unit id. */
  readonly readinessByUnitId?: ReadonlyMap<
    string,
    IMissionReadinessUnitProjection
  >;
  readonly unitTonnageById?: ReadonlyMap<string, number>;
  readonly unitBattleValueById?: ReadonlyMap<string, number>;
  readonly unresolvedUnitIds?: ReadonlySet<string>;
  readonly customBvAvailableIds?: ReadonlySet<string>;
  /** The repair-bay line items from the campaign inventory. */
  readonly repairBay: readonly IRepairBayItem[];
  /** Campaign id — used for drill-down links. */
  readonly campaignId: string;
  /** `campaign.unitMaintenance`, given only while maintenance is checked. */
  readonly maintenanceByUnitId?: Readonly<Record<string, IUnitMaintenance>>;
  /** `campaign.options.qualityNamesReversed`. */
  readonly qualityNamesReversed?: boolean;
  /**
   * Open the refit launch flow for a unit (CP3 — design D6). When
   * omitted, the per-row Refit affordance is hidden.
   */
  readonly onLaunchRefit?: (unitId: string) => void;
}

/**
 * The Mech Bay roster-wide unit-status grid. Renders an empty state when
 * the campaign has no roster units (design D7 — empty, not error).
 */
export function MechBay({
  units,
  readinessByUnitId,
  unitTonnageById,
  unitBattleValueById,
  unresolvedUnitIds,
  customBvAvailableIds,
  maintenanceByUnitId,
  qualityNamesReversed,
  repairBay,
  campaignId,
  onLaunchRefit,
}: MechBayProps): React.ReactElement {
  if (units.length === 0) {
    return (
      <EmptyState
        title="No Units in the Bay"
        message="The units of this campaign stand here, with what each needs before it can fight."
        action={
          <Link
            prefetch={false}
            href={`/gameplay/campaigns/${campaignId}/unit-market`}
            className={buttonClasses('primary')}
          >
            Go to Unit Market
          </Link>
        }
        data-testid="bay-empty"
      />
    );
  }

  // Pre-count repair tickets per unit so each row is O(1).
  const ticketCountByUnit = new Map<string, number>();
  const ammoTicketCountByUnit = new Map<string, number>();
  for (const item of repairBay) {
    ticketCountByUnit.set(
      item.unitId,
      (ticketCountByUnit.get(item.unitId) ?? 0) + 1,
    );
    if (item.kind === 'ammo') {
      ammoTicketCountByUnit.set(
        item.unitId,
        (ammoTicketCountByUnit.get(item.unitId) ?? 0) + 1,
      );
    }
  }

  return (
    <ul className="space-y-2" data-testid="mech-bay-grid">
      {units.map((unit) => (
        <MechBayRow
          key={unit.unitId}
          unit={unit}
          readiness={readinessByUnitId?.get(unit.unitId)}
          ticketCount={ticketCountByUnit.get(unit.unitId) ?? 0}
          ammoTicketCount={ammoTicketCountByUnit.get(unit.unitId) ?? 0}
          unitTonnage={unitTonnageById?.get(unit.unitId)}
          unitBattleValue={unitBattleValueById?.get(unit.unitId)}
          unresolvedSource={unresolvedUnitIds?.has(unit.unitId)}
          customBvAvailable={customBvAvailableIds?.has(unit.unitId)}
          qualityNamesReversed={qualityNamesReversed}
          maintenance={
            maintenanceByUnitId &&
            (maintenanceByUnitId[unit.unitId] ?? NEW_UNIT_MAINTENANCE)
          }
          campaignId={campaignId}
          onLaunchRefit={onLaunchRefit}
        />
      ))}
    </ul>
  );
}
