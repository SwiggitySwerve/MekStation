/**
 * Client boundary for the shared battle-rules route. Every success is a bare
 * view, parsed here and checked against the campaign and session asked for.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import {
  sharedRulesViewSchema,
  type BattleRulesRequest,
  type SharedRulesView,
} from '@/types/campaign/SharedBattleRules';

export type BattleRulesResult =
  | { readonly ok: true; readonly view: SharedRulesView }
  | { readonly ok: false; readonly error: string };

export interface IBattleRulesTarget {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly wireToken: string;
}

export const UNREADABLE_RULES =
  'The battle rules from the campaign server could not be read.';
const UNREACHABLE =
  'Could not reach the campaign server. Refresh to try again.';

export function battleRulesUrl(campaignId: string, sessionId: string): string {
  return `/api/campaigns/${encodeURIComponent(campaignId)}/battle-rules?sessionId=${encodeURIComponent(sessionId)}`;
}

function errorOf(body: unknown, status: number): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof body.error === 'string' &&
    body.error.length > 0
  )
    return body.error;
  return `The campaign server refused the request (${status}).`;
}

export async function postBattleRules(
  target: IBattleRulesTarget,
  request: BattleRulesRequest,
): Promise<BattleRulesResult> {
  let response: Response;
  try {
    response = await globalThis.fetch(
      battleRulesUrl(target.campaignId, target.sessionId),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.wireToken}`,
        },
        body: JSON.stringify(request),
      },
    );
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (!response.ok) return { ok: false, error: errorOf(body, response.status) };
  const parsed = sharedRulesViewSchema.safeParse(body);
  if (
    !parsed.success ||
    parsed.data.campaignId !== target.campaignId ||
    parsed.data.sessionId !== target.sessionId
  )
    return { ok: false, error: UNREADABLE_RULES };
  return { ok: true, view: parsed.data };
}
