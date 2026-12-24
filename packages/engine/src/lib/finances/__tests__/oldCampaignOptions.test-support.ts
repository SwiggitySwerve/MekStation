import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { PAY_ROLES } from '@/types/campaign/options/payRoles';

/** The options of a campaign saved before the salary and share options. */
export function oldCampaignOptions() {
  const absent = Object.fromEntries(
    PAY_ROLES.map(({ id }) => [`baseSalary${id}`, undefined]),
  );
  return {
    ...createDefaultCampaignOptions(),
    ...absent,
    salaryExperienceRule: undefined,
    salaryGreenMultiplier: undefined,
    salaryRegularMultiplier: undefined,
    salaryVeteranMultiplier: undefined,
    salaryEliteMultiplier: undefined,
    payoutMonthsOfficer: undefined,
    payoutMonthsOthers: undefined,
    payoutServiceBonus: undefined,
    payoutServiceBonusPercent: undefined,
    sharesForAll: undefined,
  };
}
