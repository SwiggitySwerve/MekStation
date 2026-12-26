/**
 * Salaries, payouts, running costs and what contracts pay. Meaning and default
 * are MekHQ's (e7adc2c6f campaignOptions/CampaignOption.java, lines in the
 * comments) unless it says otherwise.
 */
import {
  byKey,
  type Limits,
  number,
  oneOf,
  toggle,
} from './optionMetaBuilders';
import { PAY_ROLES } from './payRoles';

const SALARY: Limits = { min: 0, max: 100_000, step: 50 };
const TIMES: Limits = { min: 0, max: 20, step: 0.1 };
const MONTHS: Limits = { min: 0, max: 100, step: 1 };
const PERCENT: Limits = { min: 0, max: 100, step: 0.5 };

export const PAY_OPTIONS = byKey([
  // 1187.
  ...PAY_ROLES.map(({ id, label }) =>
    number(
      `baseSalary${id}`,
      `Salary Of ${label}`,
      'C-bills a month for someone of regular experience.',
      SALARY,
    ),
  ),
  // The choice is ours; 488 has the numbers.
  oneOf(
    'salaryExperienceRule',
    'Experience That Counts For Pay',
    'By skill, better people cost more from the day they are hired. By points, pay rises as a person earns experience in the campaign.',
    ['skill', 'earned'],
  ),
  ...(['Green', 'Regular', 'Veteran', 'Elite'] as const).map((level) =>
    number(
      `salary${level}Multiplier`,
      `Pay Of ${level} People`,
      `Multiplies the salary of everyone with ${level.toLowerCase()} skills.`,
      TIMES,
    ),
  ),
  // 747-756.
  number(
    'payoutMonthsOfficer',
    'Payout For Officers',
    'Monthly salaries paid to an officer who leaves in good order.',
    MONTHS,
  ),
  number(
    'payoutMonthsOthers',
    'Payout For Everyone Else',
    'Monthly salaries paid to anyone else who leaves in good order.',
    MONTHS,
  ),
  toggle(
    'payoutServiceBonus',
    'Payout Grows With Service',
    'Every year served adds to the payout.',
  ),
  number(
    'payoutServiceBonusPercent',
    'Payout Growth A Year (%)',
    'How much of a monthly salary each year served adds.',
    PERCENT,
  ),
  // 821-824; the prices are Accountant.java:82-86.
  toggle(
    'payForFood',
    'Pay For Food',
    'Food costs 240 C-bills a month for each person, and 480 for command staff.',
  ),
  toggle(
    'payForHousing',
    'Pay For Housing',
    'Housing costs 312 C-bills a month for each person, and 780 for command staff. It costs nothing during a journey.',
  ),
  // 833-836. The last choice is ours, for older campaigns.
  oneOf(
    'financialYear',
    'Financial Year',
    'How long a financial year is. When one ends, the day report says what it earned and spent. Tax can be collected then.',
    [
      'semiannual',
      'annual',
      'biennial',
      'quinquennial',
      'decennial',
      'forever',
      'calendar',
    ],
  ),
  toggle(
    'exportFinancialYear',
    'Export Every Financial Year',
    'When a financial year ends, its entries are downloaded as a CSV file.',
  ),
  // 873.
  toggle(
    'sharesForAll',
    'Shares For Everyone',
    "Everyone holds shares in the profit. Turned off, only 'Mech pilots do.",
  ),
  // 827-832.
  toggle(
    'peacetimeCosts',
    'Pay Running Costs',
    'Spare parts, training ammunition and fuel cost money every month.',
  ),
  toggle(
    'peacetimeCostsShown',
    'List Running Costs Separately',
    'Spare parts, ammunition and fuel each get their own line in the finances.',
  ),
  // 829.
  toggle(
    'runningCostsByTechnology',
    'Rare Technology Costs More To Run',
    'Spare parts cost more for advanced engines, high technology and Clan units, most of all in the years when such parts were rare.',
  ),
  // The choice is ours; the salary is RecruitmentCosts.java, 813-819 the training.
  oneOf(
    'hirePriceRule',
    'Hire Price Is Based On',
    'What a new recruit costs: two monthly salaries by job and skill, what their training would have cost, or a fixed price by job and experience.',
    ['salary', 'training', 'table'],
  ),
  number(
    'hireTrainingMultiplier',
    'Training In The Hire Price',
    'Multiplies what the training of a recruit would have cost.',
    TIMES,
  ),
  // 324-326.
  toggle(
    'trainingCostsMoney',
    'Pay For Training',
    'Improving a skill costs C-bills as well as experience points once it reaches regular or better.',
  ),
  number(
    'trainingCostMultiplier',
    'Training Price Multiplier',
    'Multiplies the C-bills a better skill costs.',
    TIMES,
  ),
  // The choice is ours: 935 and 827 pick the other two in MekHQ.
  oneOf(
    'contractPayBasis',
    'Contract Pay Is Based On',
    'What the base pay of a new contract offer is worked out from: a fixed rate for the kind of work, a month of salaries, or a share of what your units cost.',
    ['work', 'payroll', 'equipment'],
  ),
  // 1201-1207, 937, 933 and 1197.
  number(
    'contractEquipmentPercent',
    'Share Of Unit Prices (%)',
    'How much of the price of the combat units a month of a contract pays.',
    PERCENT,
  ),
  number(
    'contractDropShipPercent',
    'Share Of DropShip Prices (%)',
    'How much of the price of the DropShips a month of a contract pays.',
    PERCENT,
  ),
  number(
    'contractJumpShipPercent',
    'Share Of JumpShip Prices (%)',
    'How much of the price of the JumpShips a month of a contract pays.',
    PERCENT,
  ),
  number(
    'contractWarShipPercent',
    'Share Of WarShip Prices (%)',
    'How much of the price of the WarShips a month of a contract pays.',
    PERCENT,
  ),
  // 931.
  toggle(
    'contractPayByUnitType',
    'Pay By Unit Type',
    'Contract pay counts a set value for each kind and size of combat unit, whatever it cost, in place of the basis.',
  ),
  toggle(
    'contractPayBySaleValue',
    'Use Selling Prices',
    'Contract pay and maintenance by price count what a unit would sell for, not its new price.',
  ),
  toggle(
    'contractPayDiminishing',
    'Large Forces Earn Less A Unit',
    'Each further unit past the first ones adds less to the contract pay.',
  ),
  toggle(
    'contractPayWithoutInfantry',
    'Leave Out Infantry',
    'Conventional infantry adds nothing to the contract pay.',
  ),
  // 939.
  toggle(
    'battleLossPaysSaleValue',
    'Battle Losses At Selling Price',
    'An employer who pays for a lost unit pays what it would have sold for, not its new price.',
  ),
  // 1177-1181.
  toggle(
    'standingChangesHousing',
    'Standing Changes Food And Housing',
    'Food and housing cost less on planets of a faction that likes the company. They never cost more than usual.',
  ),
  toggle(
    'standingChangesUnitMarket',
    'Standing Changes Unit Market',
    'Factions that like the company offer it more units.',
  ),
  toggle(
    'standingChangesContractPay',
    'Standing Changes Contract Pay',
    'Employers that like the company pay more.',
  ),
]);
