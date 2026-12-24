/** A campaign has an option for every rule a hosted match offers. */
import {
  CORE_RULES,
  HOSTED_BATTLE_RULES,
} from '@/constants/scenario/battleSetupRules';
import { CAMPAIGN_BATTLE_RULES } from '@/utils/gameplay/quirkModifiers/campaignQuirks';
import { EDGE_OFF } from '@/utils/gameplay/spaModifiers/edgeOff';

it('sets each Core rule and each other hosted rule', () => {
  // Edge is a campaign option only; no battle form offers it.
  const ids = [
    ...[...CORE_RULES, ...HOSTED_BATTLE_RULES].map(({ id }) => id),
    EDGE_OFF,
  ];
  expect([...CAMPAIGN_BATTLE_RULES].sort()).toEqual([...ids].sort());
});
