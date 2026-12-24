/** A campaign has an option for every rule a hosted match offers. */
import {
  CORE_RULES,
  HOSTED_BATTLE_RULES,
} from '@/constants/scenario/battleSetupRules';
import { AUTO_EJECT_OFF } from '@/utils/gameplay/autoEjectOff';
import { CAMPAIGN_BATTLE_RULES } from '@/utils/gameplay/quirkModifiers/campaignQuirks';
import { EDGE_OFF } from '@/utils/gameplay/spaModifiers/edgeOff';

it('sets each Core rule and each other hosted rule', () => {
  // These two are campaign options only; no battle form offers them.
  const ids = [
    ...[...CORE_RULES, ...HOSTED_BATTLE_RULES].map(({ id }) => id),
    EDGE_OFF,
    AUTO_EJECT_OFF,
  ];
  expect([...CAMPAIGN_BATTLE_RULES].sort()).toEqual([...ids].sort());
});
