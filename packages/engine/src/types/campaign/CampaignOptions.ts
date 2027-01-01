import type { MedicalSystem } from '../../lib/campaign/medical/medicalTypes';
import type { IAutoAwardConfig } from './awards/autoAwardTypes';
import type { PersonnelMarketStyle } from './markets/marketTypes';
import type { PayRole } from './options/payRoles';
import type { PlanetRatingId } from './options/planetRatings';
import type { PriceGroupSettings } from './options/priceGroups';

export type TurnoverFrequency =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'annually'
  | 'never';

/** A kind of part the stores keep a share of (`restock<Kind>Percent`). */
export type StockKind =
  | 'HeatSink'
  | 'MekHead'
  | 'MekLocation'
  | 'NonRepairableLocation'
  | 'Armor'
  | 'Ammunition'
  | 'Actuator'
  | 'JumpJet'
  | 'Engine'
  | 'Weapon'
  | 'Gyro'
  | 'HeadComponent'
  | 'Other';

/** Percent of what the units carry; absent in older saves. */
type StockLevels = Readonly<
  Partial<Record<`restock${StockKind}Percent`, number>>
>;

/** A month's base salary of each group of roles, in C-bills. */
type BaseSalaries = {
  readonly [Role in PayRole as `baseSalary${Role}`]?: number;
};

/** Added to the roll to find a part, for each rating of the planet. */
type PlanetRatingModifiers = {
  readonly [Rating in PlanetRatingId as `partSearch${Rating}`]?: number;
};

export interface ICampaignOptions
  extends StockLevels, BaseSalaries, PlanetRatingModifiers {
  readonly healingRateMultiplier: number;
  readonly salaryMultiplier: number;
  readonly healingWaitingPeriod: number;
  readonly medicalSystem: MedicalSystem;
  /** Standard medical checks get harder with each injury beyond two. Absent in older saves, which means on. */
  readonly tougherHealing?: boolean;
  /** Everyone has a Toughness score (`personnel/toughness.ts`). */
  readonly useToughness?: boolean;
  /** Doctors buy and use Edge (`medical/doctorAbilities.ts`); absent means off. */
  readonly useSupportEdge?: boolean;
  readonly maxPatientsPerDoctor: number;
  readonly doctorsUseAdministration: boolean;
  /** On contract, doctors need MASH theatres for their patients; absent means off. */
  readonly useMASHTheatres?: boolean;
  /** Patients one MASH theatre has beds for; absent means 25. */
  readonly mashTheatreCapacity?: number;
  /** Monthly price of a rented MASH theatre; absent or 0 means none for rent. */
  readonly rentedHospitalPrice?: number;
  /** Monthly price of a rented field kitchen; absent or 0 means none for rent. */
  readonly rentedKitchenPrice?: number;
  /** Monthly price of a rented squad of guards; absent or 0 means none for rent. */
  readonly rentedGuardPrice?: number;
  /** Weekly price of a maintenance bay for a unit; absent or 0 means none for rent. */
  readonly rentedRepairBayPrice?: number;
  readonly xpPerMission: number;
  readonly xpPerKill: number;
  readonly xpCostMultiplier: number;
  /** Each trade has skills of its own (`personnel/tradeSkills.ts`); absent means off. */
  readonly useTradeSkills?: boolean;
  readonly trackTimeInService: boolean;
  readonly useEdge: boolean;

  readonly scenarioXP?: number;
  readonly killXPAward?: number;
  readonly killsForXP?: number;
  readonly taskXP?: number;
  readonly nTasksXP?: number;
  readonly vocationalXP?: number;
  readonly vocationalXPTargetNumber?: number;
  readonly vocationalXPCheckFrequency?: number;
  readonly adminXP?: number;
  readonly adminXPPeriod?: number;
  readonly missionFailXP?: number;
  readonly missionSuccessXP?: number;
  readonly missionOutstandingXP?: number;
  readonly useAgingEffects?: boolean;

  readonly startingFunds: number;
  readonly maintenanceCostMultiplier: number;
  readonly repairCostMultiplier: number;
  readonly acquisitionCostMultiplier: number;
  readonly payForMaintenance: boolean;
  readonly payForRepairs: boolean;
  readonly payForSalaries: boolean;
  readonly payForAmmunition: boolean;
  readonly maintenanceCycleDays: number;
  /** How a unit's maintenance is priced. Absent in older saves, which means 'flat'. */
  readonly maintenanceCostMethod?: 'flat' | 'byUnit' | 'byPrice';
  /** Units are checked every cycle and their quality moves. Absent in older saves, which means off. */
  readonly checkMaintenance?: boolean;
  /** Days spent between solo missions cost pay, upkeep and loan repayment.
   * Set when a solo campaign is created; absent in older ones, which stay free. */
  readonly soloDailyCosts?: boolean;
  /** Days spent between solo missions run the steps that roll dice: turnover,
   * maintenance checks and calendar events. Set when a solo campaign is
   * created; absent in older ones, which roll nothing. */
  readonly soloDayChecks?: boolean;
  /** With `soloDayChecks`, those days also bring a hired doctor's work and
   * captured people home. Set when a solo campaign is created; absent in older
   * ones, whose days stay as they were. */
  readonly soloDayCare?: boolean;
  readonly useLoanSystem: boolean;
  readonly useTaxes: boolean;
  readonly taxRate: number;
  readonly overheadPercent: number;
  readonly useRoleBasedSalaries: boolean;
  readonly payForSecondaryRole: boolean;
  readonly maxLoanPercent: number;
  readonly defaultLoanRate: number;
  /** Lenders look at the company (`finances/loanLimits.ts`). Absent in older saves, which means off. */
  readonly loanLimits?: boolean;
  readonly taxFrequency: 'monthly' | 'quarterly' | 'annually';
  readonly payForFood?: boolean;
  readonly payForHousing?: boolean;
  /**
   * One switch for both bills: only in campaigns from before it was split.
   * Read it through `options/foodAndHousing.ts`.
   */
  readonly useFoodAndHousing?: boolean;
  /** How long a financial year is; an older save has 'calendar'. */
  readonly financialYear?:
    | 'semiannual'
    | 'annual'
    | 'biennial'
    | 'quinquennial'
    | 'decennial'
    | 'forever'
    | 'calendar';
  readonly exportFinancialYear?: boolean;
  /**
   * One Clan and one mixed technology number for units and parts alike, and
   * one used price: only in campaigns from before those were split. Read them
   * through `priceSettings.ts` and `usedPriceShare`.
   */
  readonly clanPriceMultiplier?: number;
  readonly mixedTechPriceMultiplier?: number;
  readonly usedEquipmentMultiplier?: number;
  /**
   * Prices, buying and upkeep (`options/economyOptions.ts`). An older save
   * lacks them; `legacy` in `workingOptions.ts` says what it does then.
   */
  readonly innerSphereUnitPriceMultiplier?: number;
  readonly clanUnitPriceMultiplier?: number;
  readonly mixedTechUnitPriceMultiplier?: number;
  readonly innerSpherePartPriceMultiplier?: number;
  readonly clanPartPriceMultiplier?: number;
  readonly commonPartPriceMultiplier?: number;
  readonly mixedTechPartPriceMultiplier?: number;
  /** Prices and buying by group of units or equipment. */
  readonly priceGroups?: PriceGroupSettings;
  readonly usedPriceQualityA?: number;
  readonly usedPriceQualityB?: number;
  readonly usedPriceQualityC?: number;
  readonly usedPriceQualityD?: number;
  readonly usedPriceQualityE?: number;
  readonly usedPriceQualityF?: number;
  readonly unrepairablePartsValueMultiplier?: number;
  readonly cancelledOrderRefundMultiplier?: number;
  readonly allowInnerSpherePurchases?: boolean;
  readonly publishedRefitsOnly?: boolean;
  readonly clanAcquisitionPenalty?: number;
  readonly innerSphereAcquisitionPenalty?: number;
  readonly maxAcquisitions?: number;
  readonly noClanPartsFromInnerSphere?: boolean;
  readonly clanPartsFromInnerSpherePenalty?: number;
  readonly sellUnits?: boolean;
  readonly sellParts?: boolean;
  readonly maintenanceOnContract?: boolean;
  readonly maintenanceOffContract?: boolean;
  readonly maintenanceInTransit?: boolean;
  readonly combatMaintenanceCostMultiplier?: number;
  readonly transitMaintenanceCostMultiplier?: number;
  readonly unitMarketRarityModifier?: number;
  /** A bought unit joins at once; an older save without it has it on. */
  readonly instantUnitMarketDelivery?: boolean;
  readonly payForUnits?: boolean;
  readonly payForRecruitment?: boolean;
  /** Absent means the market's own fixed prices. */
  readonly hirePriceRule?: 'table' | 'salary' | 'training';
  readonly hireTrainingMultiplier?: number;
  readonly trainingCostsMoney?: boolean;
  readonly trainingCostMultiplier?: number;
  readonly payForTransport?: boolean;
  /** MekHQ's price for a journey, and the employer's money for it. Absent means off. */
  readonly realJourneyCosts?: boolean;
  readonly contractBasePayMultiplier?: number;
  readonly contractSupportMultiplier?: number;
  readonly contractBattleLossMultiplier?: number;
  readonly contractTransportMultiplier?: number;
  readonly contractSalvageMultiplier?: number;
  readonly useNonNegotiableTerms?: boolean;
  /** The company's reputation pays for raises when bargaining. */
  readonly reputationInBargaining?: boolean;
  readonly repaySalvageOverage?: boolean;
  readonly useClanSalvageClause?: boolean;
  /** A running contract makes parts harder or easier to find. */
  readonly restrictPartsByMission?: boolean;
  readonly personnelMarketApplicantMultiplier?: number;
  /**
   * A world of few people has fewer applicants, and a journey none
   * (`recruitShare.ts`). Absent in older saves, where it changes nothing.
   */
  readonly populationLimitsRecruits?: boolean;
  /** Absent means on, as every offer's length has always been rolled. */
  readonly variableContractLength?: boolean;
  /** Light years around the company that contract sides are drawn from. */
  readonly contractSearchRadius?: number;
  /**
   * HPG stations count in new contract offers (`contractLocation.ts`,
   * `enemySkill.ts`). Absent in older saves, where they count for nothing.
   */
  readonly hpgStations?: boolean;
  /** Who looks for parts; 'nobody' rolls at fixed odds, as older saves do. */
  readonly partSearchSkill?:
    | 'anyTech'
    | 'administration'
    | 'negotiation'
    | 'nobody';
  readonly partSearchPeople?: 'support' | 'everyone' | 'administrators';
  readonly partSearchWaitDays?: number;
  readonly compatibleAmmunition?: boolean;
  readonly noExtinctParts?: boolean;
  /** Who first built a part counts for the years it can be had. */
  readonly factionIntroductionYears?: boolean;
  readonly variableTechLevel?: boolean;
  readonly partSearchJumps?: number;
  readonly noClanTradeWithOthers?: boolean;
  readonly reportEveryPlanetSearched?: boolean;
  readonly holdDeliveriesInTransit?: boolean;
  readonly techniciansMaintainInfantry?: boolean;
  /** Cheaper refits, and maintenance, on planets with a hiring hall. */
  readonly usePlanetaryCostReductions?: boolean;
  readonly planetaryCostReductionsOnContract?: boolean;
  readonly planetaryCostReductionsForMaintenance?: boolean;
  /** The extra time of a maintenance check, 1 for none to 4. */
  readonly defaultMaintenanceTime?: number;
  readonly maintenanceCheckModifier?: number;
  readonly maintenanceByQuality?: boolean;
  readonly useEraMods?: boolean;
  readonly gentleMaintenanceDamage?: boolean;
  readonly logMaintenance?: boolean;
  readonly qualityNamesReversed?: boolean;
  readonly randomUnitQuality?: boolean;
  readonly reportMarketRestock?: boolean;
  /** Pay by the person's skill, or by the experience points they earned. */
  readonly salaryExperienceRule?: 'skill' | 'earned';
  readonly salaryGreenMultiplier?: number;
  readonly salaryRegularMultiplier?: number;
  readonly salaryVeteranMultiplier?: number;
  readonly salaryEliteMultiplier?: number;
  readonly payoutMonthsOfficer?: number;
  readonly payoutMonthsOthers?: number;
  readonly payoutServiceBonus?: boolean;
  readonly payoutServiceBonusPercent?: number;
  readonly sharesForAll?: boolean;
  readonly peacetimeCosts?: boolean;
  readonly peacetimeCostsShown?: boolean;
  readonly runningCostsByTechnology?: boolean;
  readonly contractPayBasis?: 'work' | 'payroll' | 'equipment';
  readonly contractEquipmentPercent?: number;
  readonly contractDropShipPercent?: number;
  readonly contractJumpShipPercent?: number;
  readonly contractWarShipPercent?: number;
  readonly contractPayBySaleValue?: boolean;
  readonly contractPayDiminishing?: boolean;
  readonly contractPayWithoutInfantry?: boolean;
  readonly contractPayByUnitType?: boolean;
  readonly battleLossPaysSaleValue?: boolean;
  readonly standingChangesHousing?: boolean;
  readonly standingChangesUnitMarket?: boolean;
  readonly standingChangesContractPay?: boolean;
  readonly damagedEquipmentMultiplier: number;

  readonly allowPilotCapture: boolean;
  readonly autoEject: boolean;
  /** Set to turn unit quirks off in this campaign; they apply otherwise. */
  readonly playWithoutQuirks?: boolean;
  /** Set to let weapons call their shots High, Low, Left or Right. */
  readonly calledShots?: boolean;
  /** Shots can set woods and buildings on fire. */
  readonly startingFires?: boolean;
  /** Aircraft burn fuel in battle; each battle starts with full tanks. */
  readonly fuelConsumption?: boolean;
  /** Set to cap what an ammunition explosion does inside a 'Mech. */
  readonly cappedAmmoExplosions?: boolean;
  /** The other Core house rules (see `coreRules.ts`), each off unless set. */
  readonly coreLegDamage?: boolean;
  readonly coreImmobileCharge?: boolean;
  readonly coreSeatbelt?: boolean;
  readonly coreWater?: boolean;
  readonly coreArtillery?: boolean;
  readonly coreStandingUp?: boolean;
  readonly coreLegRolls?: boolean;
  readonly coreLeglessImmobile?: boolean;
  readonly coreBreachedLeg?: boolean;
  readonly coreStrikeProne?: boolean;
  readonly coreLargeInMelee?: boolean;
  readonly coreShieldBlows?: boolean;
  readonly coreJamClearing?: boolean;
  readonly coreAutocannonHits?: boolean;
  readonly coreFlamers?: boolean;
  readonly coreAntiMissile?: boolean;
  readonly coreC3UnderEcm?: boolean;
  readonly coreProbeSmoke?: boolean;
  readonly coreProbeEcm?: boolean;
  readonly coreConsciousness?: boolean;
  readonly walkBackwardsLevels?: boolean;
  /** Set to let 'Mechs sprint (TacOps, see `movement/sprint.ts`). */
  readonly tacopsSprint?: boolean;
  /** Set to give missiles at a target with a Narc pod -1 to hit. */
  readonly narcImprovesToHit?: boolean;
  /** Set to land ATM hits in groups of 6 points instead of 5. */
  readonly atmGroupsOfSix?: boolean;
  /** Set to let a prone 'Mech fire with one arm left. */
  readonly proneFireWithOneArm?: boolean;
  /** Set to count enemy ECM at the two ends of a line only. */
  readonly ecmLineEndsOnly?: boolean;
  /** Set to give -1 to hit through woods with an active probe in range. */
  readonly probesSeeThroughWoods?: boolean;
  /** Set to let ECM suites, communications and consoles make ghost targets. */
  readonly ghostTargets?: boolean;
  readonly useAtBScenarios?: boolean;
  /**
   * Units from outside the battle's company arrive on a later turn
   * (`missionArrivals.ts`). Absent in older saves, where all start on the map.
   */
  readonly reinforcementsArriveLater?: boolean;
  /**
   * Contract battles get no weather the planet's air or heat rules out
   * (`weatherRestrictions.ts`). Absent in older saves, where any is drawn.
   */
  readonly weatherFitsPlanet?: boolean;
  /**
   * Contract battles are fought at a site of the planet (`battleSite.ts`).
   * Absent in older saves, whose battles keep the ground of a preset.
   */
  readonly planetMaps?: boolean;
  readonly difficultyMultiplier?: number;
  /**
   * How often an enemy lance is all 'Mechs, mixed or all vehicles, as weights
   * (`enemyLances.ts`). Absent in older saves, whose enemies bring 'Mechs only.
   */
  readonly enemyMechLances?: number;
  readonly enemyMixedLances?: number;
  readonly enemyVehicleLances?: number;
  /**
   * In how many contract battles of a hundred enemy fighters help
   * (`enemyAirSupport.ts`). Absent in older saves: none.
   */
  readonly enemyAirSupport?: number;

  readonly maxUnitsPerLance: number;
  readonly maxLancesPerCompany: number;
  readonly enforceFormationRules: boolean;
  readonly allowMixedFormations: boolean;
  readonly requireForceCommanders: boolean;
  readonly useCombatTeams: boolean;

  readonly dateFormat: string;
  readonly useFactionRules: boolean;
  readonly techLevel: number;

  readonly useAcquisitionSystem?: boolean;
  readonly planetAffectsParts?: boolean;
  /**
   * Gravity and air make maintenance checks harder and repairs slower
   * (`planetWork.ts`). Absent in older saves, where they change nothing.
   */
  readonly planetAffectsRepairs?: boolean;
  readonly acquisitionTransitUnit?: 'day' | 'week' | 'month';
  readonly clanPartsPenalty?: boolean;
  readonly restockParts?: boolean;
  readonly restockLevelPercent?: number;

  readonly limitByYear: boolean;
  readonly allowClanEquipment: boolean;
  /** Read `techLevel`, `limitByYear` and `allowClanEquipment` through `withPartLimits`. */
  readonly partLimitsCount?: boolean;
  readonly useRandomEvents: boolean;
  readonly usePrisonerEvents?: boolean;
  readonly useLifeEvents?: boolean;
  readonly useContractEvents?: boolean;
  readonly simulateGrayMonday?: boolean;
  readonly enableDayReportNotifications: boolean;

  readonly useTurnover: boolean;
  readonly turnoverFixedTargetNumber: number;
  readonly turnoverCheckFrequency: TurnoverFrequency;
  readonly turnoverCommanderImmune: boolean;
  readonly turnoverPayoutMultiplier: number;

  /** People tire in battle and rest on Mondays; absent means off. */
  readonly useFatigue?: boolean;
  /** Fatigue one battle adds; absent means 1. */
  readonly fatigueRate?: number;
  /** Effective fatigue that sends someone on leave; absent or 0 means never. */
  readonly fatigueLeaveThreshold?: number;
  /** Effective fatigue at which half a force stands it down; absent or 0 means never. */
  readonly fatigueUndeploymentThreshold?: number;
  /** People one field kitchen feeds; absent means 150. */
  readonly fieldKitchenCapacity?: number;
  /** Support staff need no field kitchen; absent means true. */
  readonly fieldKitchenIgnoreNonCombatants?: boolean;

  readonly trackFactionStanding: boolean;
  readonly regardChangeMultiplier: number;
  /** Outlaw status and war close systems to the company; absent means on. */
  readonly standingClosesSystems?: boolean;
  /** A liked employer's command circuit shortens recharges; absent means on. */
  readonly standingCommandCircuit?: boolean;

  readonly autoAwardConfig?: IAutoAwardConfig;

  readonly rankSystemCode?: string;

  readonly unitMarketMethod?: 'none' | 'atb_monthly';
  readonly personnelMarketStyle?: PersonnelMarketStyle;
  readonly contractMarketMethod?: 'none' | 'atb_monthly' | 'cam_ops';

  /**
   * An injury that heals without a doctor can stay for good, which gives
   * surgery something to do. Absent in older saves, where none does.
   */
  readonly permanentInjuries?: boolean;

  /** People on the roster get a share of every contract payment. */
  readonly useShareSystem?: boolean;
  /** Percent of a contract payment that is shared out. */
  readonly sharesPercent?: number;
  /** Awards are given when someone earns them, without the player. */
  readonly automaticAwards?: boolean;
  /** A pilot who becomes a veteran gains an ability. */
  readonly awardVeterancyAbilities?: boolean;
  /** People leave sooner when there are too few administrators. */
  readonly useHRStrain?: boolean;
  /** Reasons to leave that come from factions count; absent means they do. */
  readonly useFactionModifiers?: boolean;
  /** A recent promotion makes leaving less likely; absent means it does. */
  readonly useRecentPromotionModifier?: boolean;
}
