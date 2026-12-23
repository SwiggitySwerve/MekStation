/** @spec openspec/specs/coop-campaign-sync/spec.md */
import { z } from 'zod';

import { encounterPath } from '@/services/encounter/encounterApiPath';

const LinkId = z.string().trim().min(1).max(256);

/**
 * Body of `POST /api/encounters/:id/hosted-link`. Strict: the client names the
 * accepted match and the mission it claims, never any match settings. Every
 * setting is read from the server's stored match.
 */
export const HostedEncounterLinkBodySchema = z
  .object({
    missionMatchId: LinkId,
    campaignId: LinkId,
    sessionId: LinkId,
    missionId: LinkId,
    contractId: LinkId.nullable(),
    scenarioId: LinkId.nullable(),
  })
  .strict();

export type HostedEncounterLinkBody = z.infer<
  typeof HostedEncounterLinkBodySchema
>;

/** Public reply. It names ids and status only, never config or tokens. */
export interface IHostedEncounterLinkReply {
  readonly success: true;
  readonly id: string;
  readonly encounterId: string;
  readonly gameSessionId: string;
  readonly status: 'launched' | 'completed';
  readonly linked: 'created' | 'existing';
}

export function hostedEncounterLinkPath(encounterId: string): string {
  return `${encounterPath(encounterId)}/hosted-link`;
}
