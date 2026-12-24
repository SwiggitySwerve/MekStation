/** A campaign has an option for every rule a hosted match offers. */
import {
  CORE_RULES,
  HOSTED_BATTLE_RULES,
} from '@/constants/scenario/battleSetupRules';
import { CAMPAIGN_BATTLE_RULES } from '@/utils/gameplay/quirkModifiers/campaignQuirks';

it('sets each Core rule and each other hosted rule', () => {
  const ids = [...CORE_RULES, ...HOSTED_BATTLE_RULES].map(({ id }) => id);
  expect([...CAMPAIGN_BATTLE_RULES].sort()).toEqual([...ids].sort());
});
