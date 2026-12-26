/**
 * Vault Identity API
 *
 * GET - Check if identity exists, get public info, and whether whoever asks
 *       needs a password on it
 * POST - Create this device's identity; name and password are both optional
 * PATCH - Update identity (display name, avatar)
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { rejectMissingPassword } from '@/lib/api/passwordNeeded';
import { isLoopbackConnection } from '@/lib/api/security';
import { defaultDeviceName } from '@/services/vault/deviceName';
import { newPasswordError } from '@/services/vault/identityLimits';
import { getIdentityRepository } from '@/services/vault/IdentityRepository';
import {
  createIdentity,
  getPublicIdentity,
  isOpenKey,
} from '@/services/vault/IdentityService';
import { logger } from '@/utils/logger';

// =============================================================================
// Request Body Types
// =============================================================================

interface CreateIdentityBody {
  displayName?: unknown;
  password?: unknown;
}

interface UpdateIdentityBody {
  displayName?: unknown;
  avatar?: unknown;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  const repository = getIdentityRepository();

  switch (req.method) {
    case 'GET':
      return handleGet(req, res, repository);
    case 'POST':
      return handlePost(req, res, repository);
    case 'PATCH':
      return handlePatch(req, res, repository);
    default:
      res.setHeader('Allow', ['GET', 'POST', 'PATCH']);
      return res.status(405).json({ error: 'Method not allowed' });
  }
}

/**
 * GET - Check if identity exists
 */
async function handleGet(
  req: NextApiRequest,
  res: NextApiResponse,
  repository: ReturnType<typeof getIdentityRepository>,
) {
  try {
    const stored = await repository.getActive();
    const needsPassword = !isLoopbackConnection(req);

    if (!stored) {
      return res.status(200).json({
        hasIdentity: false,
        publicIdentity: null,
        hasPassword: false,
        needsPassword,
        suggestedName: defaultDeviceName(),
      });
    }

    return res.status(200).json({
      hasIdentity: true,
      publicIdentity: getPublicIdentity(stored),
      hasPassword: !isOpenKey(stored.encryptedPrivateKey),
      needsPassword,
    });
  } catch (error) {
    logger.error('Failed to check identity:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to check identity',
    });
  }
}

/**
 * POST - Create new identity
 */
async function handlePost(
  req: NextApiRequest,
  res: NextApiResponse,
  repository: ReturnType<typeof getIdentityRepository>,
) {
  try {
    const { displayName = defaultDeviceName(), password } = (req.body ??
      {}) as CreateIdentityBody;

    if (!displayName || typeof displayName !== 'string') {
      return res.status(400).json({ error: 'Display name is required' });
    }

    const trimmedName = displayName.trim();
    if (trimmedName.length === 0) {
      return res.status(400).json({ error: 'Display name cannot be empty' });
    }

    if (trimmedName.length > 100) {
      return res
        .status(400)
        .json({ error: 'Display name too long (max 100 characters)' });
    }

    if (password !== undefined && typeof password !== 'string') {
      return res.status(400).json({ error: 'Password must be text' });
    }

    if (password !== undefined) {
      const error = newPasswordError(password);
      if (error) return res.status(400).json({ error });
    }

    // Check if identity already exists
    const refuse = () =>
      res.status(409).json({
        error: 'Identity already exists. Use unlock endpoint.',
      });
    if (await repository.hasIdentity()) return refuse();
    if (password === undefined && rejectMissingPassword(req, res, null)) return;

    // Create new identity. Another window may have been quicker meanwhile.
    const stored = await createIdentity(trimmedName, password);
    if (!(await repository.saveFirst(stored))) return refuse();

    // Return only public identity (private key stays server-side)
    // NOTE: For Phase 1, password-based operations are server-side.
    // Future phases may move decryption client-side for zero-knowledge.
    return res.status(201).json({
      success: true,
      publicIdentity: getPublicIdentity(stored),
    });
  } catch (error) {
    logger.error('Failed to create identity:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to create identity',
    });
  }
}

/**
 * PATCH - Update identity
 */
async function handlePatch(
  req: NextApiRequest,
  res: NextApiResponse,
  repository: ReturnType<typeof getIdentityRepository>,
) {
  try {
    const body = req.body as UpdateIdentityBody;
    const { displayName, avatar } = body;

    const stored = await repository.getActive();
    if (!stored) {
      return res.status(404).json({ error: 'No active identity found' });
    }

    const updates: { displayName?: string; avatar?: string } = {};

    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || displayName.trim().length === 0) {
        return res.status(400).json({ error: 'Invalid display name' });
      }
      const trimmedName = displayName.trim();
      if (trimmedName.length > 100) {
        return res
          .status(400)
          .json({ error: 'Display name too long (max 100 characters)' });
      }
      updates.displayName = trimmedName;
    }

    if (avatar !== undefined) {
      updates.avatar = typeof avatar === 'string' ? avatar : undefined;
    }

    await repository.update(stored.id, updates);

    return res.status(200).json({ success: true });
  } catch (error) {
    logger.error('Failed to update identity:', error);
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to update identity',
    });
  }
}
