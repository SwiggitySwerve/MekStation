/**
 * Every campaign option the Options page offers, by section, in the order the
 * page shows them: money first, then people, forces, contracts and the rest.
 */
import { CORE_RULES_HEADING } from '@/constants/scenario/battleSetupRules';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import {
  RANK_SYSTEM_CLAN,
  RANK_SYSTEM_COMSTAR,
  RANK_SYSTEM_GENERIC_HOUSE,
  RANK_SYSTEM_MERCENARY,
  RANK_SYSTEM_SLDF,
} from '@/lib/campaign/ranks/rankSystems';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { entryAt } from '@/utils/indexed';

import type { IOptionSection } from './workingOption';

import { OPTION_META } from '../CampaignOptionGroup';
import { awardSwitches } from './awardSwitches';
import * as on from './campaignOptionConditions';
import { MONEY_SECTIONS } from './campaignOptionMoneySections';

export const CAMPAIGN_OPTION_SECTIONS: readonly IOptionSection[] = [
  ...MONEY_SECTIONS,
  {
    title: 'Experience',
    options: [
      { key: 'scenarioXP' },
      { key: 'killXPAward' },
      { key: 'killsForXP', ...on.killsCount },
      { key: 'vocationalXP' },
      { key: 'vocationalXPTargetNumber', ...on.trains },
      { key: 'vocationalXPCheckFrequency', ...on.trains },
      { key: 'taskXP', whenAbsent: 0 },
      { key: 'nTasksXP', whenAbsent: 1, ...on.worksForXP },
      { key: 'adminXP' },
      { key: 'adminXPPeriod', whenAbsent: 1, ...on.officeXP },
      { key: 'missionFailXP', whenAbsent: 0 },
      { key: 'missionSuccessXP', whenAbsent: 0 },
      { key: 'missionOutstandingXP', whenAbsent: 0 },
      { key: 'xpCostMultiplier' },
      { key: 'useTradeSkills', whenAbsent: false },
      { key: 'awardVeterancyAbilities', whenAbsent: false },
      { key: 'useAgingEffects', whenAbsent: false },
    ],
  },
  {
    title: 'Healing',
    options: [
      {
        key: 'medicalSystem',
        choices: [
          { value: MedicalSystem.ALTERNATE, label: 'Alternate' },
          { value: MedicalSystem.ADVANCED, label: 'Advanced' },
          { value: MedicalSystem.STANDARD, label: 'Standard' },
        ],
      },
      { key: 'healingRateMultiplier', ...on.restHeals },
      { key: 'healingWaitingPeriod', ...on.restHeals },
      { key: 'maxPatientsPerDoctor' },
      { key: 'doctorsUseAdministration' },
      { key: 'useMASHTheatres', whenAbsent: false },
      { key: 'mashTheatreCapacity', whenAbsent: 25, ...on.theatres },
      { key: 'tougherHealing', ...on.standardMedicine },
      { key: 'useToughness', whenAbsent: false },
      { key: 'useSupportEdge', whenAbsent: false },
      { key: 'permanentInjuries', whenAbsent: false, ...on.restHeals },
    ],
  },
  {
    title: 'Personnel',
    options: [
      {
        key: 'personnelMarketStyle',
        choices: [
          { value: PersonnelMarketStyle.DISABLED, label: 'Off' },
          { value: PersonnelMarketStyle.MEKHQ, label: 'On' },
        ],
      },
      { key: 'personnelMarketApplicantMultiplier', ...on.recruitsOffered },
      {
        key: 'populationLimitsRecruits',
        whenAbsent: false,
        ...on.recruitsOffered,
      },
      {
        key: 'rankSystemCode',
        // An unknown code uses the mercenary ranks, so they come last.
        choices: [
          RANK_SYSTEM_GENERIC_HOUSE,
          RANK_SYSTEM_SLDF,
          RANK_SYSTEM_COMSTAR,
          RANK_SYSTEM_CLAN,
          RANK_SYSTEM_MERCENARY,
        ].map(({ code, name }) => ({ value: code, label: name })),
      },
      { key: 'useTurnover' },
      {
        key: 'turnoverCheckFrequency',
        ...on.leaving,
        choices: [
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'annually', label: 'Yearly' },
          { value: 'never', label: 'Never' },
        ],
      },
      { key: 'turnoverFixedTargetNumber', ...on.leaving },
      { key: 'turnoverPayoutMultiplier', ...on.leaving },
      { key: 'payoutMonthsOfficer', ...on.leaving },
      { key: 'payoutMonthsOthers', ...on.leaving },
      { key: 'payoutServiceBonus', ...on.leaving },
      { key: 'payoutServiceBonusPercent', ...on.serviceBonus },
      { key: 'turnoverCommanderImmune', whenAbsent: false, ...on.leaving },
      { key: 'useHRStrain', whenAbsent: false, ...on.leaving },
      { key: 'useFactionModifiers', whenAbsent: true, ...on.leaving },
      { key: 'useRecentPromotionModifier', whenAbsent: true, ...on.leaving },
      { key: 'useFatigue', whenAbsent: false },
      { key: 'fatigueRate', ...on.tires },
      { key: 'fatigueLeaveThreshold', whenAbsent: 0, ...on.tires },
      { key: 'fatigueUndeploymentThreshold', whenAbsent: 0, ...on.standsDown },
      { key: 'fieldKitchenCapacity', whenAbsent: 150, ...on.tires },
      { key: 'fieldKitchenIgnoreNonCombatants', whenAbsent: true, ...on.tires },
      { key: 'trackTimeInService' },
    ],
  },
  {
    title: 'Awards',
    options: [
      { key: 'automaticAwards', whenAbsent: false },
      ...awardSwitches.map((one) => ({ ...one, ...on.awards })),
    ],
  },
  {
    title: 'Force Organization',
    options: [
      { key: 'maxUnitsPerLance', about: ['units'] },
      { key: 'allowMixedFormations', about: ['mixed', 'units'] },
      { key: 'maxLancesPerCompany', about: ['units'] },
      { key: 'enforceFormationRules', about: ['units'] },
      { key: 'requireForceCommanders' },
    ],
  },
  {
    title: 'Contracts',
    options: [
      {
        key: 'contractMarketMethod',
        whenAbsent: 'none',
        choices: [
          { value: 'atb_monthly', label: 'On' },
          { value: 'none', label: 'Off' },
        ],
      },
      { key: 'variableContractLength', ...on.contractsOffered },
      { key: 'contractSearchRadius', ...on.contractsOffered },
      { key: 'hpgStations', whenAbsent: false, ...on.contractsOffered },
      { key: 'contractBasePayMultiplier', ...on.contractsOffered },
      {
        key: 'contractPayBasis',
        whenAbsent: 'work',
        ...on.paidByBasis,
        choices: [
          { value: 'work', label: 'Kind Of Work' },
          { value: 'payroll', label: 'Payroll' },
          { value: 'equipment', label: 'Unit Prices' },
        ],
      },
      {
        key: 'contractPayByUnitType',
        about: ['units'],
        ...on.contractsOffered,
      },
      {
        key: 'contractEquipmentPercent',
        about: ['units'],
        ...on.paidByEquipment,
      },
      {
        key: 'contractDropShipPercent',
        about: ['units'],
        ...on.paidByEquipment,
      },
      {
        key: 'contractJumpShipPercent',
        about: ['units'],
        ...on.paidByEquipment,
      },
      {
        key: 'contractWarShipPercent',
        about: ['units'],
        ...on.paidByEquipment,
      },
      { key: 'contractPayBySaleValue', about: ['units'] },
      { key: 'contractPayDiminishing', ...on.paidByEquipment },
      { key: 'contractPayWithoutInfantry', ...on.contractPayBySomething },
      { key: 'contractSupportMultiplier', ...on.contractsOffered },
      { key: 'contractBattleLossMultiplier', ...on.contractsOffered },
      { key: 'battleLossPaysSaleValue', about: ['units'] },
      { key: 'contractTransportMultiplier', ...on.contractsOffered },
      { key: 'contractSalvageMultiplier', ...on.contractsOffered },
      {
        key: 'useNonNegotiableTerms',
        whenAbsent: true,
        ...on.contractsOffered,
      },
      {
        key: 'reputationInBargaining',
        whenAbsent: false,
        ...on.contractsOffered,
      },
      { key: 'rentedHospitalPrice', whenAbsent: 0, ...on.theatres },
      { key: 'rentedKitchenPrice', whenAbsent: 0, ...on.tires },
      { key: 'rentedGuardPrice', whenAbsent: 0, ...on.prisoners },
      { key: 'rentedRepairBayPrice', whenAbsent: 0, about: ['units'] },
      { key: 'repaySalvageOverage' },
      { key: 'useClanSalvageClause', about: ['units'] },
      { key: 'useAtBScenarios' },
      {
        key: 'reinforcementsArriveLater',
        whenAbsent: false,
        ...on.weeklyBattles,
      },
      { key: 'weatherFitsPlanet', whenAbsent: false, ...on.weeklyBattles },
      { key: 'planetMaps', whenAbsent: false, ...on.weeklyBattles },
      { key: 'difficultyMultiplier', ...on.weeklyBattles },
      { key: 'enemyMechLances', whenAbsent: 1, ...on.enemyVehicles },
      { key: 'enemyMixedLances', whenAbsent: 0 },
      { key: 'enemyVehicleLances', whenAbsent: 0 },
      { key: 'enemyAirSupport', whenAbsent: 0 },
      { key: 'useContractEvents', ...on.weeklyBattles },
      { key: 'usePrisonerEvents' },
      { key: 'allowPilotCapture', ...on.prisoners },
      { key: 'trackFactionStanding' },
      { key: 'regardChangeMultiplier', ...on.standing },
      {
        key: 'standingChangesUnitMarket',
        whenAbsent: false,
        about: ['units'],
        ...on.standing,
      },
      { key: 'standingChangesContractPay', ...on.standing },
      { key: 'standingClosesSystems', ...on.standing },
      { key: 'standingCommandCircuit', ...on.standing },
    ],
  },
  {
    title: 'Rules Of Battle',
    options: [
      {
        key: 'playWithoutQuirks',
        whenAbsent: true,
        about: ['units'],
        // Saved the other way round: the player turns quirks on.
        part: {
          id: 'playWithoutQuirks',
          label: entryAt(OPTION_META, 'playWithoutQuirks').label,
          description: entryAt(OPTION_META, 'playWithoutQuirks').description,
          read: ({ playWithoutQuirks }) =>
            playWithoutQuirks === undefined ? undefined : !playWithoutQuirks,
          write: (options, on) => ({ ...options, playWithoutQuirks: !on }),
        },
      },
      { key: 'useEdge' },
      { key: 'autoEject' },
      { key: 'tacopsSprint' },
      { key: 'calledShots' },
      { key: 'probesSeeThroughWoods' },
      { key: 'ghostTargets' },
      { key: 'startingFires' },
      { key: 'fuelConsumption' },
    ],
  },
  {
    title: CORE_RULES_HEADING,
    options: [
      { key: 'coreLegDamage' },
      { key: 'coreLegRolls' },
      { key: 'coreLeglessImmobile' },
      { key: 'coreBreachedLeg' },
      { key: 'coreStandingUp' },
      { key: 'coreSeatbelt' },
      { key: 'coreWater' },
      { key: 'walkBackwardsLevels' },
      { key: 'coreImmobileCharge' },
      { key: 'coreStrikeProne' },
      { key: 'coreLargeInMelee' },
      { key: 'coreShieldBlows' },
      { key: 'cappedAmmoExplosions' },
      { key: 'coreConsciousness' },
      { key: 'coreAutocannonHits' },
      { key: 'coreJamClearing' },
      { key: 'atmGroupsOfSix' },
      { key: 'coreAntiMissile' },
      { key: 'coreFlamers' },
      { key: 'coreArtillery' },
      { key: 'proneFireWithOneArm' },
      { key: 'narcImprovesToHit' },
      { key: 'ecmLineEndsOnly' },
      { key: 'coreC3UnderEcm' },
      { key: 'coreProbeSmoke' },
      { key: 'coreProbeEcm' },
    ],
  },
  {
    title: 'Events',
    options: [
      { key: 'useRandomEvents' },
      { key: 'useLifeEvents', ...on.events },
      { key: 'simulateGrayMonday', whenAbsent: false, ...on.events },
    ],
  },
  {
    title: 'Display',
    options: [{ key: 'enableDayReportNotifications' }],
  },
];
