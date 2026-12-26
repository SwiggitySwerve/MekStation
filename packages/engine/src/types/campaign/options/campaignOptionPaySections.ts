/** The sections of the Options page about pay and running costs. */
import type { IOptionSection, IWorkingOption } from './workingOption';

import * as on from './campaignOptionConditions';
import { PAY_ROLES } from './payRoles';

/** An older save has one switch for food and housing. */
const ONE_BILL: Pick<IWorkingOption, 'legacy' | 'whenAbsent'> = {
  legacy: (o) => o.useFoodAndHousing,
  whenAbsent: true,
};

export const PAY_SECTIONS: readonly IOptionSection[] = [
  {
    title: 'Pay And Upkeep',
    options: [
      { key: 'payForSalaries' },
      { key: 'salaryMultiplier', ...on.salaries },
      { key: 'useRoleBasedSalaries' },
      { key: 'payForSecondaryRole', ...on.paidByRole },
      { key: 'overheadPercent', ...on.overheads },
      { key: 'payForFood', ...ONE_BILL, ...on.paidByRole },
      { key: 'payForHousing', ...ONE_BILL, ...on.paidByRole },
      { key: 'standingChangesHousing', whenAbsent: false, ...on.housed },
      { key: 'useTaxes', ...on.paidByRole },
      { key: 'taxRate', ...on.taxed },
      {
        key: 'taxFrequency',
        ...on.taxed,
        choices: [
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'annually', label: 'Every Financial Year' },
        ],
      },
      {
        key: 'financialYear',
        // An older save collects yearly tax in January and reports nothing.
        whenAbsent: 'calendar',
        choices: [
          { value: 'semiannual', label: 'Half A Year' },
          { value: 'annual', label: 'One Year' },
          { value: 'biennial', label: 'Two Years' },
          { value: 'quinquennial', label: 'Five Years' },
          { value: 'decennial', label: 'Ten Years' },
          { value: 'forever', label: 'It Never Ends' },
          { value: 'calendar', label: 'One Year, Without A Report' },
        ],
      },
      { key: 'exportFinancialYear', ...on.booksClose },
      { key: 'peacetimeCosts' },
      { key: 'peacetimeCostsShown', ...on.runningCosts },
      { key: 'runningCostsByTechnology', ...on.runningCosts },
      { key: 'payForRecruitment' },
      {
        key: 'hirePriceRule',
        whenAbsent: 'table',
        ...on.paidHires,
        choices: [
          { value: 'salary', label: 'Two Monthly Salaries' },
          { value: 'training', label: 'Training' },
          { value: 'table', label: 'Fixed Prices' },
        ],
      },
      { key: 'hireTrainingMultiplier', ...on.hiredByTraining },
      { key: 'trainingCostsMoney' },
      { key: 'trainingCostMultiplier', ...on.paidTraining },
      { key: 'payForTransport' },
      { key: 'realJourneyCosts', whenAbsent: false, ...on.paidJourneys },
      { key: 'useLoanSystem' },
      { key: 'defaultLoanRate', ...on.lends },
      { key: 'loanLimits', whenAbsent: false, ...on.lends },
      { key: 'useShareSystem', whenAbsent: false },
      { key: 'sharesPercent', ...on.shares },
      { key: 'sharesForAll', ...on.shares },
    ],
  },
  {
    title: 'Base Salaries',
    options: [
      ...PAY_ROLES.map(({ id, before }) => ({
        key: `baseSalary${id}` as const,
        whenAbsent: before,
        ...on.paidByRole,
      })),
      {
        key: 'salaryExperienceRule',
        whenAbsent: 'earned',
        ...on.paidByRole,
        choices: [
          { value: 'skill', label: 'Skill' },
          { value: 'earned', label: 'Experience Points Earned' },
        ],
      },
      { key: 'salaryGreenMultiplier', ...on.paidBySkill },
      { key: 'salaryRegularMultiplier', ...on.paidBySkill },
      { key: 'salaryVeteranMultiplier', ...on.paidBySkill },
      { key: 'salaryEliteMultiplier', ...on.paidBySkill },
    ],
  },
];
