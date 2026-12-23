/** @spec openspec/specs/encounter-system/spec.md */
import { z } from 'zod';

import {
  campaignHouseRulesSchema,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { encounterPath } from './encounterApiPath';

const previewSchema = z.strictObject({
  campaignId: z.string().min(1),
  encounterId: z.string().min(1),
  selection: campaignHouseRulesSchema,
});
export type EncounterRulePreview = z.infer<typeof previewSchema>;

function readPreview(
  value: unknown,
  campaignId: string,
  encounterId?: string | null,
): EncounterRulePreview {
  const parsed = previewSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.campaignId !== campaignId ||
    parsed.data.encounterId !== encounterId
  )
    throw new Error(
      'Review the saved battle rules for this encounter before launch.',
    );
  return parsed.data;
}

export async function fetchEncounterPreview(
  encounterId: string,
  campaignId: string,
  signal: AbortSignal,
): Promise<EncounterRulePreview> {
  const params = new URLSearchParams({ campaignId });
  const response = await fetch(
    `${encounterPath(encounterId)}/battle-rules?${params}`,
    { cache: 'no-store', signal },
  );
  const value: unknown = await response.json();
  if (!response.ok) {
    const message = z.object({ error: z.string().min(1) }).safeParse(value);
    throw new Error(
      message.success
        ? message.data.error
        : 'Cannot verify this campaign’s battle rules.',
    );
  }
  return readPreview(value, campaignId, encounterId);
}

/** The server checks these exact values again when it accepts the launch. */
export function reviewedEncounterRules(
  preview: EncounterRulePreview | undefined,
  campaignId: string,
  encounterId?: string | null,
): RecordedHouseRules {
  return reviewHouseRules(
    readPreview(preview, campaignId, encounterId).selection,
  ).recorded;
}
