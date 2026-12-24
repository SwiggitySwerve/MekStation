/**
 * Plain words for who a campaign event or a share grant reaches. One table
 * for every screen; the stored and wire scope values stay as they are.
 */
import type { CampaignEventScope } from '@/types/campaign/CampaignSync';

/** `'team:alpha'` is of kind `'team'`; a scope with no subject is its own. */
type ScopeKindOf<Scope> = Scope extends `${infer Kind}:${string}`
  ? Kind
  : Scope;

type ScopeKind = ScopeKindOf<CampaignEventScope>;

/** A new scope value fails to compile until it has words here. */
const SCOPE_LABELS: Readonly<Record<ScopeKind, (subject: string) => string>> = {
  gm: () => 'GM Only',
  campaign: () => 'Whole Campaign',
  team: (team) => `Team ${team}`,
  player: (name) => `Private to ${name}`,
};

/** The label of `scope`; `playerName` names the player of a player scope. */
export function campaignScopeLabel(
  scope: CampaignEventScope,
  playerName: (participantId: string) => string,
): string {
  const [kind, ...rest] = scope.split(':');
  const subject = rest.join(':');
  return SCOPE_LABELS[kind as ScopeKind](
    kind === 'player' ? playerName(subject) : subject,
  );
}
