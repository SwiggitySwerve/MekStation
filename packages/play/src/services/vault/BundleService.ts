/**
 * Bundle Service
 *
 * Writes, parses and verifies shareable bundle files. `/api/vault/sign` creates
 * and signs them. Bundles contain exported units, pilots, or forces with
 * cryptographic signatures.
 */

import type {
  IShareableBundle,
  IBundleMetadata,
  IParsedBundle,
} from '@/types/vault';

import { verifyMessage } from '@/services/vault/IdentityService';

// =============================================================================
// Constants
// =============================================================================

/** Current bundle format version */
export const BUNDLE_VERSION = '1.0.0';

/** File extension for bundle files */
export const BUNDLE_FILE_EXTENSION = '.mekbundle';

// =============================================================================
// Bundle Serialization
// =============================================================================

/**
 * Serialize a bundle to a string (for file export)
 */
export function serializeBundle(bundle: IShareableBundle): string {
  return JSON.stringify(bundle, null, 2);
}

// =============================================================================
// Bundle Parsing
// =============================================================================

/**
 * Parse a bundle from a string
 */
export function parseBundle(data: string): IShareableBundle {
  try {
    const parsed: unknown = JSON.parse(data);

    // Validate and get error message if any
    const validationError = validateBundleStructure(parsed);
    if (validationError) {
      throw new Error(validationError);
    }

    return parsed as IShareableBundle;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error('Invalid bundle format: not valid JSON');
    }
    throw error;
  }
}

/**
 * Validate bundle structure and return error message if invalid
 */
function validateBundleStructure(obj: unknown): string | null {
  if (typeof obj !== 'object' || obj === null) {
    return 'Invalid bundle format: missing required fields';
  }

  const bundle = obj as Record<string, unknown>;

  // Check required top-level fields
  if (!bundle.metadata || !bundle.payload || !bundle.signature) {
    return 'Invalid bundle format: missing required fields';
  }

  if (
    typeof bundle.payload !== 'string' ||
    typeof bundle.signature !== 'string'
  ) {
    return 'Invalid bundle format: missing required fields';
  }

  // Check metadata fields
  const metadata = bundle.metadata as Record<string, unknown>;
  if (!metadata.version || !metadata.contentType) {
    return 'Invalid bundle format: missing metadata fields';
  }

  return null;
}

/**
 * Parse and verify a bundle, extracting the content
 */
export async function parseAndVerifyBundle<T>(
  bundle: IShareableBundle,
): Promise<IParsedBundle<T>> {
  // Reconstruct the signed message
  const messageToVerify = JSON.stringify(bundle.metadata) + bundle.payload;

  // Verify the signature
  const signatureValid = await verifyMessage(
    messageToVerify,
    bundle.signature,
    bundle.metadata.author,
  );

  // Parse the payload
  let items: T[];
  try {
    const parsedPayload = JSON.parse(bundle.payload) as T | T[];
    if (!Array.isArray(parsedPayload)) {
      items = [parsedPayload];
    } else {
      items = parsedPayload;
    }
  } catch {
    throw new Error('Invalid bundle payload: not valid JSON');
  }

  return {
    metadata: bundle.metadata,
    items,
    signatureValid,
    signer: bundle.metadata.author,
  };
}

// =============================================================================
// Bundle Validation
// =============================================================================

/**
 * Check if a bundle version is compatible
 */
export function isBundleVersionCompatible(version: string): boolean {
  const [major] = version.split('.');
  const [currentMajor] = BUNDLE_VERSION.split('.');
  return major === currentMajor;
}

/**
 * Validate bundle metadata
 */
export function validateBundleMetadata(metadata: IBundleMetadata): string[] {
  const errors: string[] = [];

  if (!metadata.version) {
    errors.push('Missing bundle version');
  } else if (!isBundleVersionCompatible(metadata.version)) {
    errors.push(
      `Incompatible bundle version: ${metadata.version} (expected ${BUNDLE_VERSION})`,
    );
  }

  if (!metadata.contentType) {
    errors.push('Missing content type');
  }

  if (typeof metadata.itemCount !== 'number' || metadata.itemCount < 0) {
    errors.push('Invalid item count');
  }

  if (!metadata.author?.publicKey) {
    errors.push('Missing author public key');
  }

  if (!metadata.createdAt) {
    errors.push('Missing creation timestamp');
  }

  return errors;
}
