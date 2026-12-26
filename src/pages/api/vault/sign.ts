/**
 * Vault Sign API
 *
 * POST - Sign a bundle with the active identity
 *
 * NOTE: For Phase 1, all signing happens server-side.
 * The private key never leaves the server.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type {
  IBundleMetadata,
  IShareableBundle,
  ShareableContentType,
} from '@/types/vault';

import { BUILD_VERSION } from '@/constants/appVersion';
import { rejectMissingPassword } from '@/lib/api/passwordNeeded';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import {
  API_KDF_RATE_LIMIT,
  applySecurityHeaders,
  clientRateLimitKey,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import { getIdentityRepository } from '@/services/vault/IdentityRepository';
import {
  isOpenKey,
  unlockIdentity,
  signMessage,
  getPublicIdentity,
} from '@/services/vault/IdentityService';
import { logger } from '@/utils/logger';

// =============================================================================
// Request Body Types
// =============================================================================

interface SignRequestBody {
  password?: unknown;
  contentType?: unknown;
  items?: unknown;
  description?: unknown;
  tags?: unknown;
}

interface BundleItem {
  id?: string;
  name?: string;
  [key: string]: unknown;
}

/** Current bundle format version */
const BUNDLE_VERSION = '1.0.0';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  applySecurityHeaders(res);
  if (rejectUnlessSameHost(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body as SignRequestBody;
    const { password, contentType, items, description, tags } = body;

    // Validate required fields
    if (
      password !== undefined &&
      (typeof password !== 'string' || password === '')
    ) {
      return res.status(400).json({ error: 'Password is required' });
    }

    if (
      typeof contentType !== 'string' ||
      !['unit', 'pilot', 'force', 'encounter'].includes(contentType)
    ) {
      return res.status(400).json({ error: 'Invalid content type' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required' });
    }

    const limit = rateLimit(
      clientRateLimitKey(req, 'vault-sign'),
      API_KDF_RATE_LIMIT,
    );
    if (!limit.ok) {
      rejectRateLimited(res, limit);
      return;
    }

    // Type-safe items array
    const typedItems = items as BundleItem[];

    // Get active identity
    const repository = getIdentityRepository();
    const stored = await repository.getActive();
    if (rejectMissingPassword(req, res, stored)) return;

    if (!stored) {
      return res.status(404).json({ error: 'No identity found' });
    }
    if (password === undefined && !isOpenKey(stored.encryptedPrivateKey)) {
      return res.status(400).json({ error: 'Password is required' });
    }

    // Unlock identity to get private key for signing
    let identity;
    try {
      identity = await unlockIdentity(stored, password);
    } catch {
      return res.status(401).json({ error: 'Invalid password' });
    }

    // Create bundle metadata
    const metadata: IBundleMetadata = {
      version: BUNDLE_VERSION,
      contentType: contentType as ShareableContentType,
      itemCount: typedItems.length,
      author: getPublicIdentity(identity),
      createdAt: new Date().toISOString(),
      description: typeof description === 'string' ? description : undefined,
      tags: Array.isArray(tags) ? (tags as string[]) : undefined,
      appVersion: BUILD_VERSION,
    };

    // Serialize payload
    const payload = JSON.stringify(typedItems);

    // Create message to sign (metadata + payload)
    const messageToSign = JSON.stringify(metadata) + payload;

    // Sign the message
    const signature = await signMessage(messageToSign, identity);

    // Create bundle
    const bundle: IShareableBundle = {
      metadata,
      payload,
      signature,
    };

    // Generate suggested filename
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let name: string;
    const firstItem = typedItems[0];
    if (
      typedItems.length === 1 &&
      firstItem?.name &&
      typeof firstItem.name === 'string'
    ) {
      name = firstItem.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50);
    } else {
      name = `${contentType}s-${typedItems.length}`;
    }
    const suggestedFilename = `${name}-${date}.mekbundle`;

    return res.status(200).json({
      success: true,
      bundle,
      suggestedFilename,
    });
  } catch (error) {
    logger.error('Failed to sign bundle:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to sign bundle',
    });
  }
}
