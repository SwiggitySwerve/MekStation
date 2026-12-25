import React, { useEffect, useState } from 'react';
/**
 * Campaign Mech Bay Page
 *
 * The roster-wide unit-status grid — the post-battle hub (CP2a,
 * design D2). One row per roster unit with damage state, repair-ticket
 * count, and a drill-down to the unit's Repair Bay detail.
 */

import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

import { MechBay } from '@/components/campaign/bays/MechBay';
import { RefitOrdersPanel } from '@/components/campaign/bays/RefitOrdersPanel';
import { unitCountText } from '@/components/campaign/coop/unitCountText';
import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { readCustomUnitBattleValues } from '@/lib/campaign/bays/readCustomUnitBattleValues';
import { resolveMechBayLoadout } from '@/lib/campaign/bays/resolveMechBayUnit';
import { buildCampaignCustomizerHref } from '@/lib/campaign/customizer/campaignCustomizerRoute';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { useAssignedDesignAdmissions } from '@/lib/campaign/readiness/useAssignedDesignAdmissions';
import { useCombatCatalog } from '@/lib/campaign/readiness/useCombatCatalog';
import { useReadinessAuthority } from '@/lib/campaign/readiness/useReadinessAuthority';
import { refitWait } from '@/lib/campaign/refit/refitDelivery';
import { orderRefund } from '@/lib/campaign/repair/orderPayment';
import * as CampaignShell from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { listCampaignSavedDesigns } from '@/services/units/listCampaignSavedDesigns';
import { cancelCampaignRefitOrder } from '@/stores/campaign/campaignRefitActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { RulesLevel } from '@/types/enums/RulesLevel';
import {
  formatUnitReference,
  parseUnitReference,
  UNIT_FAMILIES,
} from '@/types/unit/UnitIndex';
import { plural } from '@/utils/formatting/plural';
import { generateUUID } from '@/utils/uuid';

const MECH_BAY_LOADING = {
  title: 'Mech Bay',
  subtitle: 'Loading bay...',
  variant: 'bay',
} as const;

interface UnitsIndexApiResponse {
  readonly success: boolean;
  readonly data?: unknown;
}

export interface MechBayUnitLoadoutMaps {
  readonly unitTonnageById: ReadonlyMap<string, number>;
  readonly unitBattleValueById: ReadonlyMap<string, number>;
  readonly unresolvedUnitIds: ReadonlySet<string>;
  readonly customBvAvailableIds: ReadonlySet<string>;
}

function isUnitIndexEntryArray(value: unknown): value is IUnitIndexEntry[] {
  return Array.isArray(value);
}

/** Rows of one unit family, each under the reference a roster names it by. */
async function loadCanonicalIndexWithBV(
  family: UnitFamily,
): Promise<readonly IUnitIndexEntry[]> {
  try {
    const query = family === 'battlemechs' ? '' : `&family=${family}`;
    const response = await fetch(`/api/units?includeBV=true${query}`);
    if (!response.ok) return [];

    const payload = (await response.json()) as UnitsIndexApiResponse;
    if (!payload.success || !isUnitIndexEntryArray(payload.data)) {
      return [];
    }
    return payload.data.map((row) => ({
      ...row,
      id: formatUnitReference(row.id, family),
    }));
  } catch {
    return [];
  }
}

export function buildMechBayUnitLoadoutMaps({
  units,
  unitConfigurations,
  unitMaxStates,
  canonicalIndex,
  savedDesigns = [],
  customBattleValues,
}: {
  readonly units: readonly {
    readonly unitId: string;
    readonly unitRef?: string;
    readonly unitSource?: unknown;
    readonly tonnage?: number;
  }[];
  readonly unitConfigurations?: Readonly<
    Record<string, { readonly tonnage: number }>
  >;
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
  readonly canonicalIndex: readonly IUnitIndexEntry[];
  readonly savedDesigns?: readonly {
    readonly id: string;
    readonly tonnage: number;
    readonly battleValue?: number;
  }[];
  readonly customBattleValues?: ReadonlyMap<string, number>;
}): MechBayUnitLoadoutMaps {
  return resolveMechBayLoadout({
    units,
    unitConfigurations,
    unitMaxStates,
    canonicalIndex,
    savedDesigns,
    customBattleValues,
  });
}

export default function MechBayPage(): React.ReactElement {
  const shell = CampaignShell.useCampaignPageShell('Mech Bay');
  const readinessAuthority = useReadinessAuthority(
    shell.campaign?.id,
    shell.campaign,
  );
  const catalog = useCombatCatalog(shell.routeCampaignId ?? undefined);
  const units = useCampaignRosterStore((state) => state.units);
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const assignedDesigns = useAssignedDesignAdmissions(
    shell.campaign?.id,
    units,
    catalog,
  );
  const activeMissionRecord = useCampaignRosterStore((state) =>
    state.getActiveMission(),
  );
  const loadStatus = CampaignShell.useCampaignLoadStatus();
  const [canonicalUnitIndex, setCanonicalUnitIndex] = useState<
    readonly IUnitIndexEntry[]
  >([]);
  const [savedDesigns, setSavedDesigns] = useState<
    readonly { id: string; tonnage: number; battleValue?: number }[]
  >([]);

  const [customBattleValues, setCustomBattleValues] =
    useState<ReadonlyMap<string, number>>();
  const campaignId = shell.campaign?.id;
  useEffect(() => {
    if (!campaignId) return;
    let cancelled = false;
    void readCustomUnitBattleValues(campaignId, units).then((values) => {
      if (!cancelled) setCustomBattleValues(values);
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, units]);

  // The families on the roster, as one text that only changes with them.
  const rosterFamilies = Array.from(
    new Set(
      units.map(
        ({ unitRef }) =>
          parseUnitReference(unitRef ?? '').family ?? 'battlemechs',
      ),
    ),
  )
    .sort()
    .join();
  useEffect(() => {
    let cancelled = false;
    const loadIndexes = async () => {
      const families = UNIT_FAMILIES.filter((family) =>
        rosterFamilies.split(',').includes(family),
      );
      const index = (
        await Promise.all(families.map(loadCanonicalIndexWithBV))
      ).flat();
      const custom = await listCampaignSavedDesigns()
        .then((rows) =>
          rows.flatMap((row) => {
            if (!row.id || row.tonnage <= 0) return [];
            const battleValue =
              'bv' in row && typeof row.bv === 'number' ? row.bv : undefined;
            return [{ id: row.id, tonnage: row.tonnage, battleValue }];
          }),
        )
        .catch(() => []);
      if (!cancelled) {
        setCanonicalUnitIndex(index);
        setSavedDesigns(custom);
      }
    };
    void loadIndexes();
    return () => {
      cancelled = true;
    };
  }, [rosterFamilies]);

  const pendingPage = CampaignShell.renderPendingCampaignPage(
    shell,
    MECH_BAY_LOADING,
  );
  if (pendingPage) return pendingPage;

  const campaign = CampaignShell.getLoadedCampaign(shell);
  const repairBay = selectRepairBay(campaign);
  const activeMission = activeMissionRecord
    ? campaign.missions.get(activeMissionRecord.id)
    : undefined;
  const readinessProjection = buildMissionReadinessProjection({
    catalog,
    assignedDesigns,
    campaignId: campaign.id,
    mission: activeMission,
    units,
    pilots,
    campaign,
    authority: readinessAuthority,
    repairBay,
    maxUnits: 4,
    baseCampaignHref: `/gameplay/campaigns/${encodeURIComponent(campaign.id)}`,
  });
  const readinessByUnitId = new Map(
    readinessProjection.units.map((unit) => [unit.unit.unitId, unit]),
  );
  const {
    unitTonnageById,
    unitBattleValueById,
    unresolvedUnitIds,
    customBvAvailableIds,
  } = buildMechBayUnitLoadoutMaps({
    units,
    unitConfigurations: campaign.unitConfigurations,
    unitMaxStates: campaign.unitMaxStates,
    canonicalIndex: canonicalUnitIndex,
    savedDesigns,
    customBattleValues,
  });
  const frame = {
    title: 'Mech Bay',
    // A co-op campaign names its destroyed units apart from the total.
    subtitle: `${campaign.name} — ${
      campaign.coopSession
        ? unitCountText(
            units.length,
            units.filter((unit) => unit.readiness === 'Destroyed').length,
          )
        : plural(units.length, 'unit')
    }`,
    currentPage: 'mech-bay',
    coopRouteId: 'mech-bay',
  } as const;
  const saveError = CampaignShell.renderCampaignBaySaveError(
    campaign.id,
    loadStatus,
  );

  return (
    <CampaignShell.CampaignPageFrameFromShell shell={shell} frame={frame}>
      {saveError ?? (
        <>
          {/* Refit launch flow (CP3, design D6) — opens above the grid
              when the player picks a unit's Refit affordance. */}
          <MechBay
            units={readinessProjection.units.map((entry) => entry.unit)}
            readinessByUnitId={readinessByUnitId}
            unitTonnageById={unitTonnageById}
            unitBattleValueById={unitBattleValueById}
            unresolvedUnitIds={unresolvedUnitIds}
            customBvAvailableIds={customBvAvailableIds}
            maintenanceByUnitId={
              campaign.options.checkMaintenance
                ? (campaign.unitMaintenance ?? {})
                : undefined
            }
            qualityNamesReversed={campaign.options.qualityNamesReversed}
            repairBay={repairBay}
            campaignId={campaign.id}
            onLaunchRefit={(unitId) => {
              window.location.assign(
                buildCampaignCustomizerHref({
                  campaignId: campaign.id,
                  unitId,
                  missionId: activeMissionRecord?.id,
                  returnTo: 'mek-stable',
                  campaignDate: campaign.currentDate.toISOString(),
                  budget: campaign.finances.balance.amount,
                  rulesLevel: RulesLevel.STANDARD,
                  refitConstraints: 'campaign-owned-refit',
                  editorUnitId: generateUUID(),
                }),
              );
            }}
          />
        </>
      )}
      <RefitOrdersPanel
        key={campaign.id}
        waitFor={(orderId) => refitWait(campaign, orderId)}
        orders={campaign.refitOrders ?? []}
        unitNames={new Map(units.map((u) => [u.unitId, u.unitName]))}
        readOnly={campaign.coopSession?.mode === 'guest'}
        refundOf={(paid) => orderRefund(campaign, paid)}
        onCancel={async (orderId) => {
          const result = await cancelCampaignRefitOrder(campaign.id, orderId);
          // A failed local save leaves the cancelled order dirty; Retry Save
          // persists that same terminal record without another transition.
          if (!result.applied && result.order?.status !== 'cancelled')
            return result;
          const saved = await useCampaignPersistenceStore
            .getState()
            .saveCampaign();
          return saved.status === 'saved'
            ? { applied: true }
            : {
                applied: false,
                reason: 'Refit cancellation was not saved.',
              };
        }}
      />
    </CampaignShell.CampaignPageFrameFromShell>
  );
}
