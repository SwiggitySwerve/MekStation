/** @spec openspec/specs/encounter-system/spec.md */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { EncounterRulesRefused } from '@/lib/campaign/authority/encounterRules';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from './routeHelpers';

const querySchema = z.strictObject({
  id: z.string().trim().min(1),
  campaignId: z.string().trim().min(1),
});

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): void {
  res.setHeader('Cache-Control', 'private, no-store');
  if (
    rejectUnlessSameHost(req, res) ||
    rejectUnexpectedMethod(req, res, ['GET'])
  )
    return;
  const params = querySchema.safeParse(req.query);
  if (!params.success) {
    res
      .status(400)
      .json({ error: 'A single encounter and campaign are required.' });
    return;
  }
  if (!initializeApiDatabase(res)) return;
  const { id, campaignId } = params.data;
  try {
    const repository = getEncounterRepository();
    const encounter = repository.getEncounterById(id);
    if (!encounter) {
      res.status(404).json({ error: 'Encounter not found.' });
      return;
    }
    const source = repository.battleRules(encounter, campaignId);
    if (!source)
      throw new EncounterRulesRefused('Cannot confirm campaign rules.');
    res
      .status(200)
      .json({ campaignId, encounterId: id, selection: source.rules.selection });
  } catch (error) {
    if (error instanceof EncounterRulesRefused) {
      res.status(409).json({ error: error.message });
      return;
    }
    sendCaughtApiError(res, error, 'Cannot confirm campaign rules.');
  }
}
