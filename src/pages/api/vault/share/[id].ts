/**
 * Share Link By ID API
 *
 * GET - Get share link details
 * PATCH - Update share link (label, expiry, maxUses, active status)
 * DELETE - Delete share link
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { rejectMissingQueryString } from '@/api-routes/routeHelpers';
import { getShareLinkService } from '@/services/vault/ShareLinkService';
import { normalizeVaultExpiry } from '@/services/vault/vaultExpiry';
import { logger } from '@/utils/logger';

// =============================================================================
// Request Body Types
// =============================================================================

interface UpdateShareLinkBody {
  label?: unknown;
  expiresAt?: unknown;
  maxUses?: unknown;
  isActive?: unknown;
}

type ShareLinkService = ReturnType<typeof getShareLinkService>;

interface MutationResult {
  readonly success: boolean;
  readonly error?: string;
}

/** A field's write, why its value is refused, or null when it was not sent. */
type FieldStep = (() => Promise<MutationResult>) | string | null;

function labelStep(
  body: UpdateShareLinkBody,
  service: ShareLinkService,
  id: string,
): FieldStep {
  const { label } = body;
  if (label === undefined) return null;
  if (label !== null && typeof label !== 'string') {
    return 'label must be a string or null';
  }
  return () =>
    service.updateLabel(id, label === null ? null : label.trim() || null);
}

function expiryStep(
  body: UpdateShareLinkBody,
  service: ShareLinkService,
  id: string,
): FieldStep {
  if (body.expiresAt === undefined) return null;
  if (body.expiresAt !== null && typeof body.expiresAt !== 'string') {
    return 'expiresAt must be a string or null';
  }
  let expiresAt: string | null;
  try {
    expiresAt = normalizeVaultExpiry(body.expiresAt);
  } catch {
    return 'expiresAt must be a valid ISO date';
  }
  return () => service.updateExpiry(id, expiresAt);
}

function maxUsesStep(
  body: UpdateShareLinkBody,
  service: ShareLinkService,
  id: string,
): FieldStep {
  const { maxUses } = body;
  if (maxUses === undefined) return null;
  if (maxUses !== null && (typeof maxUses !== 'number' || maxUses < 1)) {
    return 'maxUses must be a positive number or null';
  }
  return () =>
    service.updateMaxUses(id, maxUses === null ? null : Math.floor(maxUses));
}

function activeStep(
  body: UpdateShareLinkBody,
  service: ShareLinkService,
  id: string,
): FieldStep {
  if (body.isActive === undefined) return null;
  if (typeof body.isActive !== 'boolean') return 'isActive must be a boolean';
  const { isActive } = body;
  return () => (isActive ? service.reactivate(id) : service.deactivate(id));
}

/** Every sent field is checked before the first one is written. */
async function applyShareLinkPatch(
  body: UpdateShareLinkBody,
  service: ShareLinkService,
  id: string,
  res: NextApiResponse,
): Promise<boolean> {
  const writes: Array<() => Promise<MutationResult>> = [];
  for (const fieldStep of [labelStep, expiryStep, maxUsesStep, activeStep]) {
    const step = fieldStep(body, service, id);
    if (typeof step === 'string') {
      res.status(400).json({ error: step });
      return false;
    }
    if (step) writes.push(step);
  }

  for (const write of writes) {
    const result = await write();
    if (!result.success) {
      res.status(400).json({ error: result.error });
      return false;
    }
  }

  return true;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  const id = rejectMissingQueryString(req, res, 'id', 'Invalid share link ID');
  if (!id) return;

  const service = getShareLinkService();

  switch (req.method) {
    case 'GET':
      return handleGet(req, res, service, id);
    case 'PATCH':
      return handlePatch(req, res, service, id);
    case 'DELETE':
      return handleDelete(req, res, service, id);
    default:
      res.setHeader('Allow', ['GET', 'PATCH', 'DELETE']);
      return res.status(405).json({ error: 'Method not allowed' });
  }
}

/**
 * GET - Get share link details
 */
async function handleGet(
  _req: NextApiRequest,
  res: NextApiResponse,
  service: ShareLinkService,
  id: string,
) {
  try {
    const link = await service.getById(id);

    if (!link) {
      return res.status(404).json({ error: 'Share link not found' });
    }

    return res.status(200).json({
      link,
      url: service.buildUrl(link.token),
      webUrl: service.buildWebUrl(link.token),
      isValid: service.isLinkValid(link),
      remainingUses: service.getRemainingUses(link),
    });
  } catch (error) {
    logger.error('Failed to get share link:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to get share link',
    });
  }
}

/**
 * PATCH - Update share link
 */
async function handlePatch(
  req: NextApiRequest,
  res: NextApiResponse,
  service: ShareLinkService,
  id: string,
) {
  try {
    const body = req.body as UpdateShareLinkBody;

    // Check link exists
    const existing = await service.getById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Share link not found' });
    }

    const updated = await applyShareLinkPatch(body, service, id, res);
    if (!updated) return;

    // Return updated link
    const updatedLink = await service.getById(id);
    return res.status(200).json({
      success: true,
      link: updatedLink,
    });
  } catch (error) {
    logger.error('Failed to update share link:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to update share link',
    });
  }
}

/**
 * DELETE - Delete share link
 */
async function handleDelete(
  _req: NextApiRequest,
  res: NextApiResponse,
  service: ShareLinkService,
  id: string,
) {
  try {
    const result = await service.delete(id);

    if (!result.success) {
      return res.status(404).json({ error: result.error });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    logger.error('Failed to delete share link:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to delete share link',
    });
  }
}
