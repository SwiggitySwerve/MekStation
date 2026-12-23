/**
 * The stable public identity of one hosted mission. Readiness and gameplay
 * settings are bound by the server's separate request fingerprint.
 */
import { sha256Sync } from '@/utils/events/hashUtils';

const prefix = 'coop-';
const digest = /^[0-9a-f]{64}$/;

export function coopMissionMatchId(
  campaignId: string,
  sessionId: string,
  missionId: string,
  /** Battles the contract already counts: each one is a match of its own. */
  battlesFought = 0,
): string {
  return (
    prefix +
    sha256Sync(
      JSON.stringify([
        campaignId,
        sessionId,
        missionId,
        ...(battlesFought > 0 ? [battlesFought] : []),
      ]),
    )
  );
}
export function isCoopMissionMatchId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(prefix) &&
    digest.test(value.slice(prefix.length))
  );
}
