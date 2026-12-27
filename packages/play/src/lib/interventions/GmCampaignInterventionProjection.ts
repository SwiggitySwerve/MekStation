import type { Transaction } from '@/types/campaign/Transaction';
import type {
  IGmCampaignInterventionDomainPayload,
  IGmCampaignInterventionState,
  IGmCampaignProjectedEffect,
  IGmCampaignProjectedTransaction,
  IGmCampaignPublicEffect,
  IGmPrivateMetadata,
  IInterventionLedgerRecord,
} from '@/types/interventions';

import { salvageReport } from '@/lib/campaign/salvage/storedSalvage';
import { Money } from '@/types/campaign/Money';

import { projectedEffectsForRecord } from './gmInterventionHelpers';

type CampaignRecord = IInterventionLedgerRecord<
  IGmPrivateMetadata,
  IGmCampaignPublicEffect,
  IGmCampaignInterventionDomainPayload
>;

export function projectCampaignEffectsForRecord(
  record: CampaignRecord,
): readonly IGmCampaignProjectedEffect[] {
  return projectedEffectsForRecord(record);
}

export function applyGmCampaignProjectedEffects(
  state: IGmCampaignInterventionState,
  effects: readonly IGmCampaignProjectedEffect[],
): IGmCampaignInterventionState {
  return effects.reduce(
    (next, effect) =>
      appendGmCampaignEvent(
        applyGmCampaignProjectedEffect(next, effect),
        effect,
      ),
    state,
  );
}

function applyGmCampaignProjectedEffect(
  state: IGmCampaignInterventionState,
  effect: IGmCampaignProjectedEffect,
): IGmCampaignInterventionState {
  switch (effect.family) {
    case 'salvage-allocation':
      return applySalvageAllocationEffect(state, effect);
    case 'repair-ticket':
      return applyRepairTicketEffect(state, effect);
    case 'funds-transaction':
      return applyFundsTransactionEffect(state, effect);
    case 'inventory-lot':
      return applyInventoryLotEffect(state, effect);
    case 'base-unit-state':
      return applyBaseUnitStateEffect(state, effect);
  }
}

function applySalvageAllocationEffect(
  state: IGmCampaignInterventionState,
  effect: Extract<
    IGmCampaignProjectedEffect,
    { readonly family: 'salvage-allocation' }
  >,
): IGmCampaignInterventionState {
  const report = salvageReport(state, effect.matchId);
  const next = { ...(state.salvageAllocations ?? {}) };
  if (effect.after) {
    next[effect.matchId] = effect.after;
  } else {
    delete next[effect.matchId];
  }

  return {
    ...state,
    salvageAllocations: next,
    // The report keeps saying how the salvage was divided.
    ...(report && {
      salvageReports: { ...state.salvageReports, [effect.matchId]: report },
    }),
  };
}

/**
 * `rows` with the matching row replaced by `after`, or with `after` at the end;
 * with no `after`, every matching row is dropped.
 */
function withRow<T>(
  rows: readonly T[],
  matches: (row: T) => boolean,
  after: T | undefined,
): T[] {
  if (!after) return rows.filter((row) => !matches(row));
  const index = rows.findIndex(matches);
  return index < 0 ? [...rows, after] : rows.with(index, after);
}

function applyRepairTicketEffect(
  state: IGmCampaignInterventionState,
  effect: Extract<
    IGmCampaignProjectedEffect,
    { readonly family: 'repair-ticket' }
  >,
): IGmCampaignInterventionState {
  return {
    ...state,
    repairQueue: withRow(
      state.repairQueue ?? [],
      (ticket) => ticket.ticketId === effect.ticketId,
      effect.after,
    ),
  };
}

function applyFundsTransactionEffect(
  state: IGmCampaignInterventionState,
  effect: Extract<
    IGmCampaignProjectedEffect,
    { readonly family: 'funds-transaction' }
  >,
): IGmCampaignInterventionState {
  const existing = state.finances.transactions.filter(
    (transaction) => transaction.id !== effect.transactionId,
  );

  return {
    ...state,
    finances: {
      ...state.finances,
      balance: Money.fromCents(effect.after.balanceCents),
      transactions: [
        ...existing,
        projectedTransactionToTransaction(effect.after.transaction),
      ],
    },
  };
}

function applyInventoryLotEffect(
  state: IGmCampaignInterventionState,
  effect: Extract<
    IGmCampaignProjectedEffect,
    { readonly family: 'inventory-lot' }
  >,
): IGmCampaignInterventionState {
  return {
    ...state,
    partsInventory: withRow(
      state.partsInventory ?? [],
      (item) => item.inventoryId === effect.inventoryId,
      effect.after,
    ),
  };
}

function applyBaseUnitStateEffect(
  state: IGmCampaignInterventionState,
  effect: Extract<
    IGmCampaignProjectedEffect,
    { readonly family: 'base-unit-state' }
  >,
): IGmCampaignInterventionState {
  const touchesCombatState = Object.prototype.hasOwnProperty.call(
    effect.after,
    'combatState',
  );
  const touchesConfiguration = Object.prototype.hasOwnProperty.call(
    effect.after,
    'configuration',
  );
  const nextCombatStates = { ...state.unitCombatStates };
  const nextConfigurations = { ...(state.unitConfigurations ?? {}) };

  if (touchesCombatState) {
    if (effect.after.combatState) {
      nextCombatStates[effect.unitId] = effect.after.combatState;
    } else {
      delete nextCombatStates[effect.unitId];
    }
  }

  if (touchesConfiguration) {
    if (effect.after.configuration) {
      nextConfigurations[effect.unitId] = effect.after.configuration;
    } else {
      delete nextConfigurations[effect.unitId];
    }
  }

  return {
    ...state,
    ...(touchesCombatState ? { unitCombatStates: nextCombatStates } : {}),
    ...(touchesConfiguration ? { unitConfigurations: nextConfigurations } : {}),
  };
}

function appendGmCampaignEvent(
  state: IGmCampaignInterventionState,
  effect: IGmCampaignProjectedEffect,
): IGmCampaignInterventionState {
  return {
    ...state,
    gmInterventionEvents: [...(state.gmInterventionEvents ?? []), effect],
  };
}

function projectedTransactionToTransaction(
  projected: IGmCampaignProjectedTransaction,
): Transaction {
  return {
    id: projected.id,
    type: projected.type,
    amount: Money.fromCents(projected.amountCents),
    date: new Date(projected.date),
    description: projected.description,
  };
}
