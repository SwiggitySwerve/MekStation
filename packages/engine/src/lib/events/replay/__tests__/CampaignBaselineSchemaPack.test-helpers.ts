import { ZodError } from 'zod';

import type { CampaignEventType } from '@/types/campaign/CampaignSync';

import { CAMPAIGN_BASELINE_SCHEMA_PACK } from '../CampaignBaselineSchemaPack';

interface IZodRefusal {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  readonly keys?: readonly string[];
}

/**
 * Runs `payload` through the parse the pack registers for `eventType` and
 * returns each zod issue's code, path and (for unknown keys) keys, or null
 * when the payload parses.
 */
export function refusal(
  eventType: CampaignEventType,
  payload: unknown,
): readonly IZodRefusal[] | null {
  const parse = CAMPAIGN_BASELINE_SCHEMA_PACK.find(
    (registration) => registration.eventType === eventType,
  )?.schemas[0]?.parse;
  if (!parse) throw new Error(`No registered parse for ${eventType}`);
  try {
    parse(payload);
    return null;
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return error.issues.map((issue) => ({
      code: issue.code,
      path: issue.path,
      ...('keys' in issue ? { keys: issue.keys } : {}),
    }));
  }
}
