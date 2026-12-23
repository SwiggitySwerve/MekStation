/**
 * `GET /api/units/custom/:id/eligibility` orchestration.
 *
 * Answers whether one saved custom design can enter combat and join a new
 * Solo campaign, with a reason and next step for each refusal. The verdicts
 * come from `readSavedDesignEligibility`, which reads the real combat and
 * Solo enrollment owners. The response is never cached, so a design saved
 * again is rechecked on the next request.
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import type { ISavedDesignEligibility } from '@/types/unit/SavedDesignEligibility';

import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
  type ApiErrorResponse,
} from './routeHelpers';

export function handleCustomDesignEligibility(
  req: NextApiRequest,
  res: NextApiResponse<ISavedDesignEligibility | ApiErrorResponse>,
): void {
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  const id = rejectMissingQueryString(req, res, 'id', 'Missing design id');
  if (!id) return;
  if (!initializeApiDatabase(res)) return;
  try {
    const eligibility = readSavedDesignEligibility(id);
    res.setHeader('Cache-Control', 'no-store');
    if (!eligibility) {
      res.status(404).json({ error: 'Saved design not found' });
      return;
    }
    res.status(200).json(eligibility);
  } catch (error) {
    sendCaughtApiError(res, error, 'Design eligibility unavailable');
  }
}
