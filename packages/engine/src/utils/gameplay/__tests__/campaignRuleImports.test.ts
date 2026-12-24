/**
 * A page that loads the sprint rule first must still find every rule id: the
 * rules import the quirks, so the ids live in files that import nothing.
 */
import '@/utils/gameplay/movement/sprint';
import {
  CORE_RULES,
  HOSTED_BATTLE_RULES,
} from '@/constants/scenario/battleSetupRules';
import { CAMPAIGN_BATTLE_RULES } from '@/utils/gameplay/quirkModifiers/campaignQuirks';

it('knows every rule id whichever file loads first', () => {
  const ids = [...CORE_RULES, ...HOSTED_BATTLE_RULES].map(({ id }) => id);
  expect([...CAMPAIGN_BATTLE_RULES].sort()).toEqual([...ids].sort());
});
