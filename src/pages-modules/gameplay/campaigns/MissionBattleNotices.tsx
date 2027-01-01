import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMission } from '@/types/campaign/Mission';

import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import { launchedBattleName } from './missionContractDisplay';

/** The mission's launched battles, each with its name once there are several. */
export function MissionBattleNotices({
  campaign,
  mission,
  battles,
  onRecorded,
}: {
  readonly campaign: ICampaign;
  readonly mission: IMission;
  readonly battles: readonly CoopBattle[];
  readonly onRecorded: () => Promise<void>;
}): React.ReactElement {
  return (
    <>
      {battles.map((battle) => (
        <CoopBattleNotice
          key={battle.matchId}
          campaignId={campaign.id}
          sessionId={getCoopMatchId(campaign.coopSession)}
          battle={battle}
          isHost={campaign.coopSession?.mode === 'host'}
          name={
            battles.length > 1
              ? launchedBattleName(mission, battle.scenarioId, campaign.forces)
              : undefined
          }
          onRecorded={onRecorded}
        />
      ))}
    </>
  );
}
