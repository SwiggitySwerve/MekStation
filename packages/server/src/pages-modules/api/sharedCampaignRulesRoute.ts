/** @spec openspec/specs/coop-campaign-sync/spec.md */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { expectedScopeForCampaign } from '@/lib/campaign/authority/campaignSessionScope';
import {
  sharedCampaignRules,
  SharedRulesForbidden,
} from '@/lib/campaign/authority/sharedCampaignRules';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { battleRulesRequestSchema } from '@/types/campaign/SharedBattleRules';
import { logger } from '@/utils/logger';

import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';

const query = z.strictObject({
  id: z.string().min(1),
  sessionId: z.string().min(1),
});

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  if (
    rejectUnlessSameHost(req, res) ||
    rejectUnexpectedMethod(req, res, ['POST']) ||
    !initializeApiDatabase(res)
  )
    return;
  const params = query.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: 'Invalid campaign or session.' });
    return;
  }
  const { id, sessionId } = params.data;
  try {
    const auth = await authenticateRequest(
      req,
      undefined,
      expectedScopeForCampaign(id),
    );
    if (!auth.ok) {
      res.status(401).json({ error: 'Sign in to the campaign again.' });
      return;
    }
    const entry = getCampaignHostRegistry().get(sessionId);
    if (!entry || entry.campaignId !== id) throw new SharedRulesForbidden();
    const parsed = battleRulesRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid battle rules request.' });
      return;
    }
    res
      .status(200)
      .json(await sharedCampaignRules(entry, auth.playerId, parsed.data));
  } catch (error) {
    if (error instanceof SharedRulesForbidden) {
      res.status(403).json({ error: error.message });
      return;
    }
    logger.warn('[campaign] Rules review or save refused.', error);
    res.status(409).json({
      error:
        'Cannot confirm these rules. Refresh the campaign and review the saved choices.',
    });
  }
}
