import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';

import { previewSoloEncounter, launchSoloEncounter } from '../soloEncounter';
import { setupSolo, withSoloDatabase } from './soloFixture';
withSoloDatabase();
it.each([LIFECYCLE_RULES_READER_MAX + 1, 'invalid'])(
  'refuses a contract with unsupported lifecycle rules %s when creating, reviewing or launching',
  async (version) => {
    const { access, selection, newEncounter } = setupSolo('snapshot');
    const request = {
      ...previewSoloEncounter(access, selection).request,
      launchId: 'inert',
    };
    soloDatabase()
      .prepare(
        "UPDATE campaigns SET payload=json_set(payload,'$.body.missions[0][1].lifecycleRulesVersion',?) WHERE id=?",
      )
      .run(version, access.campaignId);
    expect(() => previewSoloEncounter(access, selection)).toThrow(
      /contract rules/i,
    );
    expect(() => newEncounter('scenario-B')).toThrow(/contract rules/i);
    await expect(launchSoloEncounter(access, request)).rejects.toThrow(
      /contract rules/i,
    );
  },
);
