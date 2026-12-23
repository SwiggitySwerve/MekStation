/**
 * Solo flat supply rates, in C-bills per purchased unit. Repair tickets name
 * abstract parts (`standard-armor-pt`, `ammo-<bin>`) with no market price
 * owner, so Solo uses these provisional rates instead of upstream parity.
 * Labor is free and stocked parts cost nothing.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { RepairTicketKind } from '@/types/campaign/RepairTicket';

export const SOLO_SUPPLY_RATES = {
  armor: 625,
  structure: 1250,
  ammo: 100,
  component: 10_000,
} as const satisfies Record<Exclude<RepairTicketKind, 'heat-recovery'>, number>;
