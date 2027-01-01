import { HomeDoorPanel } from '@/components/multiplayer/HomeDoorControl';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/**
 * Lets a friend on another computer at home join this co-op campaign. Drawn
 * for the host while this browser holds the host's sign-in for the session.
 */
export function CampaignHomeDoor({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): React.ReactElement | null {
  const hosts = useHostsCoopSession(coopSession);
  const matchId = getCoopMatchId(coopSession);
  const token = readCoopCampaignToken(matchId);
  if (!hosts || !token || !matchId || !coopSession?.roomCode) return null;
  return <HomeDoorPanel matchId={matchId} auth={token} inCampaign />;
}
