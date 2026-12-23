/**
 * Between missions the local source owns the work, the date, the expense
 * and any pilot skill change. They share the campaign checkpoint transaction.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/changes/recover-between-solo-missions/specs/campaign-combat-loop/spec.md
 */

import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';
import type { SerializedCampaignRosterState } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { IPilot } from '@/types/pilot';

import { adaptAssignedConstruction } from '@/engine/adapters/adaptAssignedDesign';
import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import {
  matchesAssignedMaxima,
  sameMaxima,
  unitMaxStateFromAdapted,
} from '@/lib/campaign/maxState/unitMaxStateResolver';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloRecoverySchema } from '@/types/campaign/SoloRecovery';
import { logger } from '@/utils/logger';

import {
  planSoloRecovery,
  recoveryTransactionId,
} from '../recovery/planSoloRecovery';
import {
  assertSoloOperationHead,
  readSoloAuthority,
  resolveSoloSource,
  soloDatabase,
  type ISoloAuthority,
} from './soloAuthority';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

export class SoloRecoveryRefused extends Error {
  constructor() {
    super(
      'This order is unavailable. Check the price, supplies and pilot requirements.',
    );
  }
}

function recoveryPlans(
  source: ISoloAuthority,
  roster: SerializedCampaignRosterState,
) {
  const pilots = new Map<string, IPilot>();
  const vault = getPilotRepository();
  for (const entry of roster.pilots) {
    const pilot = vault.getById(entry.pilotId);
    if (pilot) pilots.set(entry.pilotId, pilot);
  }
  const verified = new Map<string, IDesignTechnology>();
  const targets = new Set(
    source.record.body.repairQueue
      ?.filter(isActiveRepairTicket)
      .map((row) => row.unitId),
  );
  for (const unit of roster.units) {
    const design = targets.has(unit.unitId)
      ? verifiedWorkshopDesign(source, unit)
      : undefined;
    if (design) verified.set(unit.unitId, design);
  }
  return planSoloRecovery(source, roster, pilots, verified);
}

/** A damaged legacy order must leave the rest of the desk usable. Only the
 * optional preview can degrade. The write path always rechecks the source.
 */
export function soloRecoveryQuotes(
  source: ISoloAuthority,
): Pick<ISoloOperationDesk, 'recovery' | 'recoveryUnavailable'> {
  try {
    const roster = soloRoster(source.record.body);
    return {
      recovery: recoveryPlans(source, roster).map(({ quote }) => quote),
    };
  } catch (error) {
    logger.warn('Solo recovery preview unavailable', {
      campaignId: source.record.campaignId,
      error,
    });
    return {
      recoveryUnavailable:
        'Recovery orders are unavailable. Check the campaign roster and repair records.',
    };
  }
}

/** The desk and acceptance check the same assigned copy. A library edit
 * cannot change the limits of a machine already serving in a company. */
function verifiedWorkshopDesign(
  source: ISoloAuthority,
  unit: SerializedCampaignRosterState['units'][number],
): IDesignTechnology | undefined {
  const { campaignId, body } = source.record;
  const { unitId } = unit;
  const limits = body.unitMaxStates?.[unitId];
  const copy = readAssignedDesign(campaignId, unit, soloDatabase());
  if (
    !unit.unitRef ||
    !limits ||
    copy?.kind !== 'bound' ||
    body.unitCombatStates[unitId]?.unitId !== unitId ||
    !matchesAssignedMaxima(unit, limits) ||
    (limits.assignedCopy && limits.assignedCopy.digest !== copy.digest)
  )
    return undefined;
  try {
    return sameMaxima(
      limits,
      unitMaxStateFromAdapted(
        unitId,
        adaptAssignedConstruction(unit.unitRef, copy),
      ),
    )
      ? copy.design
      : undefined;
  } catch (error) {
    logger.warn('Solo repair limits unavailable', {
      campaignId,
      unitId,
      error,
    });
    return undefined;
  }
}

export function recoverSoloCampaign(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const command = soloRecoverySchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloAuthority(db, access);
    const { body, campaignId } = source.record;
    // Retry the original expense before checking the new head. The next
    // deployment can already be open when an earlier response is lost.
    const receipt = recoveryTransactionId(source, command);
    if (body.finances.transactions.some((row) => row.id === receipt)) return;
    assertSoloOperationHead(source.head, command.expected);
    const roster = soloRoster(body);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
    const plan = recoveryPlans(resolveSoloSource(source), roster).find(
      ({ quote }) => quote.id === command.quoteId,
    );
    if (!plan) throw new SoloOperationConflict('changed');
    if (!plan.apply) throw new SoloRecoveryRefused();
    const updated = plan.apply();
    if (plan.skills) {
      const id = plan.quote.pilotId;
      if (
        !id ||
        !getPilotRepository().update(id, { skills: plan.skills }).success
      )
        throw new Error('Could not save pilot training');
    }
    saveSoloProgress(db, access, source, {
      ...updated,
      updatedAt: new Date().toISOString(),
    });
  }).immediate();
}
