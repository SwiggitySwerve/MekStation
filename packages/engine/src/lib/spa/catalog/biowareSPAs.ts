/**
 * Manei Domini bioware implants (26 total — 24 MD set + proto DNI + suicide).
 * Source: MegaMek OptionsConstants.java — MD implants block.
 */

import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { bioware } from './builders';

export const BIOWARE_SPAS: readonly ISPADefinition[] = [
  bioware({
    id: 'artificial_pain_shunt',
    displayName: 'Artificial Pain Shunt',
    description: 'Damage immunity against specified attack types.',
  }),
  bioware({
    id: 'vdni',
    displayName: 'VDNI',
    description:
      'Vehicular Direct Neural Interface: reduced piloting/gunnery TNs while jacked in.',
    pipelines: ['to-hit', 'psr'],
  }),
  bioware({
    id: 'bvdni',
    displayName: 'Buffered VDNI',
    description: 'Buffered neural interface: reduced feedback damage.',
    pipelines: ['to-hit', 'psr'],
  }),
  bioware({
    id: 'pl_enhanced',
    displayName: 'Prosthetic Limbs, Enhanced',
    description:
      "Infantry prosthetics: the unit's enhanced limbs work in its own hex.",
    pipelines: ['damage'],
  }),
  bioware({
    id: 'pl_ienhanced',
    displayName: 'Prosthetic Limbs, Improved Enhanced',
    description:
      "Infantry prosthetics: the unit's two kinds of enhanced limbs work in its own hex.",
    pipelines: ['damage'],
  }),
  bioware({
    id: 'pl_masc',
    displayName: 'Prosthetic Leg MASC',
    description: 'Leg infantry: +1 MP and +1 to be hit.',
    pipelines: ['movement'],
  }),
  bioware({
    id: 'pl_extra_limbs',
    displayName: 'Prosthetic Limbs, Extraneous',
    description:
      'Infantry built with extraneous limbs: their weapons add damage in its own hex.',
    pipelines: ['damage'],
  }),
  bioware({
    id: 'pl_tail',
    displayName: 'Prosthetic Tail, Enhanced',
    description: 'Infantry: more damage in its own hex at +2 to hit.',
    pipelines: ['damage'],
  }),
  bioware({
    id: 'pl_glider',
    displayName: 'Prosthetic Wings, Glider',
    description:
      'Infantry: the platoon may drop any number of levels. No use in a trace atmosphere or a vacuum.',
    pipelines: ['movement'],
  }),
  bioware({
    id: 'pl_flight',
    displayName: 'Prosthetic Wings, Powered Flight',
    description:
      'Infantry: the platoon flies on 2 MP, 1 with support weapons, in place of its own movement. No use in a trace atmosphere or a vacuum.',
    pipelines: ['movement'],
  }),
  bioware({
    id: 'cyber_imp_audio',
    missingSystem: 'sensors',
    displayName: 'Sensory Implant: Enhanced Audio',
    description: 'Functions as a 2-hex active probe for infantry detection.',
    pipelines: ['sensors'],
  }),
  bioware({
    id: 'cyber_imp_visual',
    missingSystem: 'sensors',
    displayName: 'Sensory Implant: IR/EM Optical',
    description: 'Functions as a 2-hex active probe for infantry.',
    pipelines: ['sensors'],
  }),
  bioware({
    id: 'cyber_imp_laser',
    displayName: 'Sensory Implant: Laser/Telescopic',
    description: '-1 to-hit for ranged infantry attacks.',
    pipelines: ['to-hit'],
  }),
  bioware({
    id: 'mm_implants',
    displayName: 'Multi-Modal Sensory Implant',
    description: 'Combines audio/optical/laser implants.',
    pipelines: ['sensors', 'to-hit'],
  }),
  bioware({
    id: 'enh_mm_implants',
    displayName: 'Enhanced Multi-Modal Implants',
    description: 'Upgraded combined sensory package.',
    pipelines: ['sensors', 'to-hit'],
  }),
  bioware({
    id: 'comm_implant',
    displayName: 'Cybernetic Comm Implant',
    description:
      'As a spotter, 1 less on the roll of indirect LRM fire. Infantry with it sets mines off on a roll 1 higher.',
    pipelines: ['to-hit'],
  }),
  bioware({
    id: 'boost_comm_implant',
    displayName: 'Boosted Comm Implant',
    description: 'Comm implant features plus a C3i node.',
    pipelines: ['to-hit', 'special'],
  }),
  bioware({
    id: 'dermal_armor',
    displayName: 'Myomer Implants: Dermal Armor',
    description: 'Incoming damage reduced.',
    pipelines: ['damage'],
  }),
  bioware({
    id: 'dermal_camo_armor',
    displayName: 'Myomer Implants: Camouflage Armor',
    description: 'Camouflage bonuses to concealment.',
    pipelines: ['to-hit'],
  }),
  bioware({
    id: 'tsm_implant',
    displayName: 'Myomer Implants: Triple Strength',
    description: 'Enhanced physical attack damage.',
    pipelines: ['damage'],
  }),
  bioware({
    id: 'triple_core_processor',
    displayName: 'Triple-Core Processor',
    description: 'Combined combat and data-processing bonus.',
    pipelines: ['initiative', 'to-hit'],
  }),
  bioware({
    id: 'filtration_implants',
    displayName: 'Filtration Implants',
    description: 'Infantry: gas effuser attacks cannot affect the platoon.',
    pipelines: ['special'],
  }),
  bioware({
    id: 'gas_effuser_pheromone',
    displayName: 'Gas Effuser: Pheromone',
    description:
      "Infantry: a melee order that gives a platoon in the unit's own hex +1 to hit for the battle.",
    pipelines: ['special'],
  }),
  bioware({
    id: 'gas_effuser_toxin',
    displayName: 'Gas Effuser: Toxin',
    description:
      "Infantry: a melee order that poisons a platoon in the unit's own hex.",
    pipelines: ['special'],
  }),
  bioware({
    id: 'proto_dni',
    displayName: 'Prototype Direct Neural Interface',
    description: 'Early-generation DNI implant — reduced neural bandwidth.',
    pipelines: ['to-hit', 'psr'],
  }),
  bioware({
    id: 'suicide_implants',
    displayName: 'Explosive Suicide Implants',
    description:
      'Infantry: a weapon phase order to detonate. Enemies in its hex are also hurt by every trooper a platoon loses.',
    pipelines: ['special'],
  }),
];
