/**
 * Mounts the shared battle rules for a co-op session whose member token is
 * stored in this browser. Without a token there is nothing to show.
 */
import { useMemo, type ReactElement } from 'react';

import {
  readCoopCampaignToken,
  type ICoopCampaignStoredToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';

import { SharedBattleRulesPanel } from './SharedBattleRulesPanel';
import { useSharedBattleRules } from './useSharedBattleRules';

export interface ISharedBattleRulesPanelConnectedProps {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionLaunch?: boolean;
  /** Changes when a saved campaign frame arrives, prompting a fresh read. */
  readonly refreshKey?: unknown;
}

export function SharedBattleRulesPanelConnected({
  campaignId,
  sessionId,
  refreshKey,
  missionLaunch,
}: ISharedBattleRulesPanelConnectedProps): ReactElement | null {
  const token = useMemo(() => readCoopCampaignToken(sessionId), [sessionId]);
  if (!token) return null;
  return (
    <SharedRulesForToken
      key={`${campaignId}\u0000${sessionId}\u0000${token.wireToken}`}
      campaignId={campaignId}
      token={token}
      refreshKey={refreshKey}
      missionLaunch={missionLaunch}
    />
  );
}

function SharedRulesForToken({
  campaignId,
  token,
  refreshKey,
  missionLaunch,
}: {
  readonly campaignId: string;
  readonly token: ICoopCampaignStoredToken;
  readonly refreshKey: unknown;
  readonly missionLaunch?: boolean;
}): ReactElement {
  const rules = useSharedBattleRules(
    {
      campaignId,
      sessionId: token.matchId,
      wireToken: token.wireToken,
    },
    refreshKey,
  );
  return (
    <SharedBattleRulesPanel
      missionLaunch={missionLaunch}
      view={rules.view}
      loadError={rules.loadError}
      actionError={rules.actionError}
      busy={rules.busy}
      onRefresh={rules.refresh}
      onSave={rules.save}
      onAcknowledge={rules.acknowledge}
    />
  );
}
