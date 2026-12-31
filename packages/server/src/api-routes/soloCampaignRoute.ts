/**
 * An HttpOnly cookie is issued before creation, so a lost creation reply
 * cannot strand a committed campaign. A subsequent Begin never takes over
 * an existing workspace. A successful request by the proven owner of one
 * sends the same credential again for another year. The owner can also read
 * it for a recovery file; `SignIn` with that file is the one request whose
 * body holds it, and it must match the campaign's stored hash. No other body
 * or action names its own authority.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  loadAircraftForces,
  loadRatedForces,
  loadVehicleForces,
} from '@/constants/scenario/rats/factionForces';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { StaleHouseRulesError } from '@/lib/campaign/authority/campaignRulesCommand';
import { SoloSeatRefused } from '@/lib/campaign/authority/soloAssignment';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { SoloEnrollmentError } from '@/lib/campaign/authority/soloEnrollment';
import { SoloHeldPeopleRefused } from '@/lib/campaign/authority/soloHeldPeople';
import { SoloHiringRefused } from '@/lib/campaign/authority/soloHiring';
import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { SoloRecoveryRefused } from '@/lib/campaign/authority/soloRecovery';
import { SoloPurchaseRefused } from '@/lib/campaign/authority/soloUnitPurchase';
import { SoloSaleRefused } from '@/lib/campaign/authority/soloUnitSale';
import { assertSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { CampaignActionRefused } from '@/lib/campaign/battle/campaignAction';
import { soloBattleView } from '@/lib/campaign/battle/soloBattleView';
import { soloCommandSchema } from '@/lib/campaign/battle/soloCommand';
import { SoloDeploymentCapacityError } from '@/lib/campaign/battle/soloDeploymentCapacity';
import { StaleBattleReviewError } from '@/lib/campaign/battle/soloEncounter';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { loadCrewEquipment } from '@/lib/campaign/personnel/vehicleCrewSize';
import { soloApiPath } from '@/lib/campaign/soloRoutes';
import { loadStarMap } from '@/lib/starmap/starMap';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  hasSoloBinding,
  isSoloCredential,
  newSoloCredential,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import { UnsupportedBattleUnitError } from '@/types/unit/CombatUnitFamily';
import { UnusableBoardError } from '@/utils/gameplay/importedBoard';
import { logger } from '@/utils/logger';

import { initializeApiDatabase, rejectUnexpectedMethod } from './routeHelpers';
import { executeSoloRequest } from './soloCampaignCommands';

const COOKIE = 'mekstation-solo';
const querySchema = z.strictObject({
  id: soloRequestIdSchema,
  matchId: soloRequestIdSchema.optional(),
});
const ownerRefusal = {
  error: 'Open this solo campaign in the browser that created it.',
  code: 'OWNER_REQUIRED',
};

/** Sets the owner's sign-in on the reply, to last a year from now. */
function sendSignIn(
  req: NextApiRequest,
  res: NextApiResponse,
  campaignId: string,
  credential: string,
): void {
  const secure =
    'encrypted' in req.socket && req.socket.encrypted ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    COOKIE +
      '=' +
      credential +
      '; Path=' +
      soloApiPath(campaignId) +
      '; HttpOnly; SameSite=Strict; Max-Age=31536000' +
      secure,
  );
}

function reportFailure(res: NextApiResponse, error: unknown) {
  if (error instanceof StaleHouseRulesError) {
    const { saved, current, conflictingFields } = error;
    return res.status(409).json({
      code: 'RULES_CONFLICT',
      error: error.message,
      saved,
      current,
      conflictingFields,
    });
  }
  if (error instanceof StaleBattleReviewError)
    return res.status(409).json({ code: 'STALE_REVIEW', error: error.message });
  if (error instanceof SoloOperationConflict)
    return res
      .status(409)
      .json({ code: 'CAMPAIGN_CHANGED', error: error.message });
  if (error instanceof SoloRecoveryRefused)
    return res
      .status(422)
      .json({ code: 'RECOVERY_REFUSED', error: error.message });
  if (error instanceof SoloSeatRefused)
    return res.status(422).json({ code: 'SEAT_REFUSED', error: error.message });
  if (error instanceof SoloHiringRefused)
    return res
      .status(422)
      .json({ code: 'HIRING_REFUSED', error: error.message });
  if (error instanceof SoloHeldPeopleRefused)
    return res
      .status(422)
      .json({ code: 'CHOICE_REFUSED', error: error.message });
  if (error instanceof SoloSaleRefused)
    return res.status(422).json({ code: 'SALE_REFUSED', error: error.message });
  if (error instanceof SoloPurchaseRefused)
    return res
      .status(422)
      .json({ code: 'PURCHASE_REFUSED', error: error.message });
  if (error instanceof CampaignActionRefused) {
    // Invalid engine events can contain the rejected command and private rolls.
    const message = /^[A-Za-z][A-Za-z .'-]{1,120}$/.test(error.message)
      ? error.message
      : 'That action is unavailable. Check your selection and try again.';
    return res.status(422).json({ code: 'ACTION_REFUSED', error: message });
  }
  if (error instanceof SoloEnrollmentError)
    return res
      .status(422)
      .json({ code: 'ENROLLMENT_REFUSED', error: error.message });
  if (
    error instanceof SoloDeploymentCapacityError ||
    error instanceof UnusableBoardError ||
    error instanceof UnsupportedBattleUnitError
  )
    return res
      .status(422)
      .json({ code: 'DEPLOYMENT_REFUSED', error: error.message });
  if (error instanceof Error) {
    if (
      error.message === 'Verified solo owner required' ||
      error.message === 'Verified solo workspace required'
    )
      return res.status(403).json(ownerRefusal);
    if (error.message === 'Solo battle unavailable')
      return res.status(404).json({ error: 'This battle is unavailable.' });
    if (
      error.message === 'Stale battle action' ||
      error.message === 'Battle is not active' ||
      error.message === 'No opponent activation'
    )
      return res.status(409).json({
        code: 'STALE_ACTION',
        error: 'The battle changed. Reload it before choosing another action.',
      });
    if (error.message === 'Campaign battle is not complete')
      return res
        .status(409)
        .json({ error: 'Finish this battle before applying its result.' });
    if (error.message === 'Campaign ID already used with different enrollment')
      return res.status(409).json({
        error: 'This campaign was already created. Reopen it from Campaigns.',
      });
    if (
      !('code' in error) &&
      !(error instanceof z.ZodError) &&
      error.name === 'Error'
    )
      return res.status(409).json({
        code: 'CAMPAIGN_CHANGED',
        error:
          'This operation is unavailable. Reload the campaign and check the deployment.',
      });
  }
  logger.error('[solo campaign] Unable to complete the requested operation.');
  return res.status(500).json({
    error:
      'The operation could not be saved. Reload to check what was saved, then retry.',
  });
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  if (rejectUnlessSameHost(req, res)) return;
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  const query = querySchema.safeParse(req.query);
  if (
    !query.success ||
    (req.method === 'POST' && query.data.matchId !== undefined)
  ) {
    res.status(400).json({ error: 'Invalid campaign or battle identifier.' });
    return;
  }
  if (
    req.method === 'POST' &&
    req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
  ) {
    res.status(415).json({ error: 'Use a JSON request.' });
    return;
  }
  const post =
    req.method === 'POST' ? soloCommandSchema.safeParse(req.body) : undefined;
  if (post && !post.success) {
    res.status(400).json({ error: 'Invalid solo campaign request.' });
    return;
  }
  if (
    !initializeApiDatabase(res, () => ({
      error: 'Campaign storage is unavailable.',
    }))
  )
    return;
  try {
    const { id: campaignId, matchId } = query.data;
    const command = post?.data;
    const credential =
      command?.kind === 'SignIn' ? command.signIn : req.cookies[COOKIE];
    const bound = hasSoloBinding(soloDatabase(), campaignId);
    if (command?.kind === 'Begin' && !bound) {
      if (readCampaign(campaignId).kind !== 'not_found') {
        res.status(409).json({ error: 'That campaign ID is already in use.' });
        return;
      }
      sendSignIn(req, res, campaignId, newSoloCredential());
      res.status(200).json({ campaignId });
      return;
    }
    if (!isSoloCredential(credential)) {
      res.status(403).json(ownerRefusal);
      return;
    }
    const access = { campaignId, credential };
    // An unbound Create has no owner to check yet; every other request does.
    const proven = bound || command?.kind !== 'Create';
    if (proven) assertSoloWorkspace(access);
    // Only a successful reply to a proven owner renews the sign-in.
    const answer = (data: unknown): void => {
      if (proven) sendSignIn(req, res, campaignId, credential);
      res.status(200).json(data);
    };
    if (command?.kind === 'Begin' || command?.kind === 'SignIn') {
      answer({ campaignId });
      return;
    }
    if (command?.kind === 'ReadSignIn') {
      answer({ campaignId, signIn: credential });
      return;
    }
    // The desk and its commands draw contract offers, which need the map, and
    // count the seats of vehicles.
    // Preparing an operation draws its enemy.
    await Promise.all([
      loadStarMap(),
      loadCrewEquipment(),
      command?.kind === 'Prepare' && loadRatedForces(),
      command?.kind === 'Prepare' && loadVehicleForces(),
      command?.kind === 'Prepare' && loadAircraftForces(),
    ]);
    if (command) {
      answer(await executeSoloRequest(access, command));
      return;
    }
    const data = matchId
      ? { battle: soloBattleView(access, matchId) }
      : { desk: soloOperationDesk(access) };
    answer(data);
  } catch (error) {
    reportFailure(res, error);
  }
}
