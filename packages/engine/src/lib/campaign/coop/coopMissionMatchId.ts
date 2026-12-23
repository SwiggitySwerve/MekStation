/**
 * The stable public identity of one hosted mission. Readiness and gameplay
 * settings are bound by the server's separate request fingerprint.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { sha256Sync } from '@/utils/events/hashUtils';

const prefix = 'coop-';
const digest = /^[0-9a-f]{64}$/;

export function coopMissionMatchId(
  campaignId: string,
  sessionId: string,
  missionId: string,
): string {
  return (
    prefix + sha256Sync(JSON.stringify([campaignId, sessionId, missionId]))
  );
}
export function isCoopMissionMatchId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(prefix) &&
    digest.test(value.slice(prefix.length))
  );
}
