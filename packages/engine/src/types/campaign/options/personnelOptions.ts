import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults } from './campaignOptionMeta';

export const PERSONNEL_OPTIONS: Record<string, ICampaignOptionMeta> = {
  healingRateMultiplier: {
    key: 'healingRateMultiplier',
    label: 'Healing Speed',
    description:
      'Days of recovery a wounded pilot makes up each day. 1 is normal, 0.5 is every other day.',
    type: 'number',
    min: 0.1,
    max: 10,
    step: 0.1,
    defaultValue: defaults.healingRateMultiplier,
  },
  salaryMultiplier: {
    key: 'salaryMultiplier',
    label: 'Salary Multiplier',
    description: 'Multiplies every salary. 1 is normal.',
    type: 'number',
    min: 0,
    max: 10,
    step: 0.1,
    defaultValue: defaults.salaryMultiplier,
  },
  healingWaitingPeriod: {
    key: 'healingWaitingPeriod',
    label: 'Healing Waiting Period',
    description:
      "Days between a doctor's checks on an injury, counted from the day it happened. At 1 the doctor checks every day; the days between count as rest.",
    type: 'number',
    min: 1,
    max: 30,
    step: 1,
    defaultValue: defaults.healingWaitingPeriod,
  },
  medicalSystem: {
    key: 'medicalSystem',
    label: 'Medical System',
    description:
      'Standard heals a wound in about a week, sooner with a doctor. Advanced injuries take weeks, a doctor treats each one once for better or worse, and neglect can stall them. Alternate rolls for every injury every day with a doctor, on Mondays without, and a bad last roll leaves it permanent.',
    type: 'enum',
    enumValues: Object.values(MedicalSystem),
    defaultValue: defaults.medicalSystem,
  },
  tougherHealing: {
    key: 'tougherHealing',
    label: 'Tougher Healing',
    description:
      'A doctor finds each injury harder to heal for every injury beyond two.',
    type: 'boolean',
    defaultValue: defaults.tougherHealing,
  },
  useToughness: {
    key: 'useToughness',
    label: 'Toughness',
    description:
      'One person in 36 is tougher than others and one is frailer. It counts on every roll to stay awake in battle and on Alternate healing rolls, and the tough need fewer days for Advanced and Alternate injuries.',
    type: 'boolean',
    defaultValue: defaults.useToughness ?? false,
  },
  useTradeSkills: {
    key: 'useTradeSkills',
    label: 'Skills For Each Trade',
    description:
      'A trade somebody learns has its own Gunnery and Piloting: it starts at 8, costs less to learn and is trained by itself. Trades learned before keep their values until they are trained. While this is off, everybody uses the same skills in every trade, and the values stay stored.',
    type: 'boolean',
    defaultValue: defaults.useTradeSkills ?? true,
  },
  useSupportEdge: {
    key: 'useSupportEdge',
    label: 'Edge For Doctors',
    description:
      'Doctors can buy Edge and use it to roll a treatment that went wrong again. Points they have bought are kept while this is off, and count again when it is on. Edge in battle has its own option, Use Edge.',
    type: 'boolean',
    defaultValue: defaults.useSupportEdge ?? false,
  },
  maxPatientsPerDoctor: {
    key: 'maxPatientsPerDoctor',
    label: 'Patients Per Doctor',
    description: 'How many patients one doctor can treat at a time.',
    type: 'number',
    min: 1,
    max: 100,
    step: 1,
    defaultValue: defaults.maxPatientsPerDoctor,
  },
  doctorsUseAdministration: {
    key: 'doctorsUseAdministration',
    label: 'Doctors Use Administration',
    description:
      'An experienced doctor can treat more patients, a green one fewer.',
    type: 'boolean',
    defaultValue: defaults.doctorsUseAdministration,
  },
  useMASHTheatres: {
    key: 'useMASHTheatres',
    label: 'Doctors Need MASH Theaters',
    description:
      'On contract and planetside, doctors treat only as many patients as the MASH theaters in your forces have beds for.',
    type: 'boolean',
    defaultValue: defaults.useMASHTheatres ?? false,
  },
  mashTheatreCapacity: {
    key: 'mashTheatreCapacity',
    label: 'Beds Per MASH Theater',
    description: 'Patients one MASH theater has beds for.',
    type: 'number',
    min: 1,
    max: 1000,
    step: 1,
    defaultValue: defaults.mashTheatreCapacity ?? 25,
  },
  xpPerMission: {
    key: 'xpPerMission',
    label: 'XP Per Mission',
    description: 'XP awarded per mission',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    defaultValue: defaults.xpPerMission,
  },
  xpPerKill: {
    key: 'xpPerKill',
    label: 'XP Per Kill',
    description: 'XP awarded per kill',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    defaultValue: defaults.xpPerKill,
  },
  xpCostMultiplier: {
    key: 'xpCostMultiplier',
    label: 'Skill Cost Multiplier',
    description: 'Multiplies the experience a better skill costs. 1 is normal.',
    type: 'number',
    min: 0,
    max: 10,
    step: 0.1,
    defaultValue: defaults.xpCostMultiplier,
  },
  trackTimeInService: {
    key: 'trackTimeInService',
    label: 'Show Time In Service',
    description: 'Shows how long each person has served on their Service tab.',
    type: 'boolean',
    defaultValue: defaults.trackTimeInService,
  },
  useEdge: {
    key: 'useEdge',
    label: 'Use Edge',
    description:
      "Pilots bring their Edge points into this campaign's battles. Off, they start every battle with none.",
    type: 'boolean',
    defaultValue: defaults.useEdge,
  },
  rankSystemCode: {
    key: 'rankSystemCode',
    label: 'Rank System',
    description:
      'What ranks are called, who counts as an officer and what a rank pays.',
    type: 'string',
    defaultValue: defaults.rankSystemCode,
  },
  permanentInjuries: {
    key: 'permanentInjuries',
    label: 'Permanent Injuries',
    description:
      'One in six injuries that heal without a doctor stays until surgery.',
    type: 'boolean',
    defaultValue: defaults.permanentInjuries,
  },
  useShareSystem: {
    key: 'useShareSystem',
    label: 'Profit Shares',
    description:
      'People get a share of every contract payment, and officers more.',
    type: 'boolean',
    defaultValue: defaults.useShareSystem,
  },
  sharesPercent: {
    key: 'sharesPercent',
    label: 'Shared Part',
    description: 'Percent of each contract payment that is shared out.',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    defaultValue: defaults.sharesPercent,
  },
  automaticAwards: {
    key: 'automaticAwards',
    label: 'Automatic Awards',
    description: 'Medals and ribbons are given as soon as someone earns them.',
    type: 'boolean',
    defaultValue: defaults.automaticAwards,
  },
  awardVeterancyAbilities: {
    key: 'awardVeterancyAbilities',
    label: 'Abilities For Veterans',
    description: 'A pilot who becomes a veteran gains one ability for free.',
    type: 'boolean',
    defaultValue: defaults.awardVeterancyAbilities,
  },
};
