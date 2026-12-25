/**
 * Edge triggers — reroll abilities for specific failure types (15).
 * Source: MegaMek OptionsConstants.java — edge trigger block.
 */

import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { edge } from './builders';

export const EDGE_SPAS: readonly ISPADefinition[] = [
  edge({
    id: 'edge_when_headhit',
    displayName: 'Edge: Head Hit',
    description: 'Reroll a head hit.',
  }),
  edge({
    id: 'edge_when_tac',
    displayName: 'Edge: Through Armor Crit',
    description: 'Reroll a through-armor critical.',
  }),
  edge({
    id: 'edge_when_ko',
    displayName: 'Edge: Pilot KO',
    description: 'Reroll a pilot-blackout consciousness check.',
  }),
  edge({
    id: 'edge_when_explosion',
    displayName: 'Edge: Critical Explosion',
    description: 'Reroll a critical that would trigger an ammo explosion.',
  }),
  edge({
    id: 'edge_when_masc_fails',
    displayName: 'Edge: MASC / Supercharger Failure',
    description: 'Reroll a MASC / Supercharger failure check.',
  }),
  edge({
    id: 'edge_when_uac_jams_or_malfunctions',
    displayName: 'Edge: Autocannon Jam',
    description: 'Reroll the attack roll that jams an autocannon.',
  }),
  edge({
    id: 'edge_when_risc_fail',
    displayName: 'Edge: RISC Malfunction',
    description: 'Reroll the attack roll that blows up a RISC pulse module.',
  }),
  edge({
    id: 'edge_when_eject_fails',
    displayName: 'Edge: Failed Ejection',
    description: 'Reroll a failed ejection roll.',
  }),
  edge({
    id: 'edge_when_fire',
    displayName: 'Edge: Burning Hex',
    description: 'Reroll a failed roll to come through a fire unharmed.',
  }),
  edge({
    id: 'edge_when_breach',
    displayName: 'Edge: Hull Breach',
    description: 'Reroll a roll that breaches the hull.',
  }),
  edge({
    id: 'edge_when_aero_alt_loss',
    displayName: 'Edge: Aero Altitude Loss',
    description: 'Reroll an altitude loss that would crash the aircraft.',
  }),
  edge({
    id: 'edge_when_aero_explosion',
    displayName: 'Edge: Aero Critical Explosion',
    description: 'Reroll an explosion of fuel or a gun aboard an aircraft.',
  }),
  edge({
    id: 'edge_when_aero_ko',
    displayName: 'Edge: Aero Pilot KO',
    description: 'Reroll an aerospace / Conventional / Small-Craft pilot KO.',
  }),
  edge({
    id: 'edge_when_aero_lucky_crit',
    displayName: 'Edge: Aero Lucky Crit',
    description: 'Avoid the critical hits of an attack roll of 12.',
  }),
  edge({
    id: 'edge_when_aero_nuke_crit',
    missingSystem: 'aircraft_maneuvers',
    displayName: 'Edge: Aero Nuke Crit',
    description: 'Reroll a nuclear missile SI damage roll.',
  }),
  edge({
    id: 'edge_when_aero_unit_cargo_lost',
    missingSystem: 'aircraft_maneuvers',
    displayName: 'Edge: Transport Cargo Lost',
    description:
      'Reroll a transported-unit-loss check (DropShip / JumpShip / WarShip / Space Station).',
  }),
];
