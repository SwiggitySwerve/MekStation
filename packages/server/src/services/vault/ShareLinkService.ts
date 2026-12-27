import type {
  IShareLink,
  IShareLinkOptions,
  IShareLinkRedeemResult,
  PermissionLevel,
  PermissionScopeType,
  ContentCategory,
} from '@/types/vault';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  isVaultExpiryValid,
  normalizeVaultExpiry,
} from '@/services/vault/vaultExpiry';

import { scopeValidationError } from './scopeValidationError';
import {
  getShareLinkRepository,
  type ShareLinkRepository,
} from './ShareLinkRepository';

export interface ICreateShareLinkOptions {
  scopeType: PermissionScopeType;
  /** ID of item/folder (null for category/all) */
  scopeId?: string | null;
  /** Category for category-level shares */
  scopeCategory?: ContentCategory | null;
  level: PermissionLevel;
  /** Expiry time (null for never) */
  expiresAt?: string | null;
  /** Max uses (null for unlimited) */
  maxUses?: number | null;
  /** Optional label */
  label?: string;
}

export interface IShareLinkOperationResult {
  success: boolean;
  link?: IShareLink;
  url?: string;
  error?: string;
}

function shareLinkOperationFailure(
  error: unknown,
  fallback: string,
): IShareLinkOperationResult {
  return {
    success: false,
    error: error instanceof Error ? error.message : fallback,
  };
}

/** Default base URL for share links */
const DEFAULT_BASE_URL = 'mekstation://share';

/** Web fallback URL pattern */
const WEB_BASE_URL = '/share';

/**
 * Share Link Service for managing shareable URLs
 */
export class ShareLinkService {
  private repository: ShareLinkRepository;
  private baseUrl: string;

  constructor(repository?: ShareLinkRepository, baseUrl?: string) {
    this.repository = repository || getShareLinkRepository();
    this.baseUrl = baseUrl || DEFAULT_BASE_URL;
  }

  readonly create = async (
    options: ICreateShareLinkOptions,
  ): Promise<IShareLinkOperationResult> => {
    try {
      if (!options.level) {
        return { success: false, error: 'Permission level is required' };
      }

      const scopeError = scopeValidationError(options);
      if (scopeError) return { success: false, error: scopeError };

      const linkOptions: IShareLinkOptions = {
        level: options.level,
        expiresAt: normalizeVaultExpiry(options.expiresAt || null),
        maxUses: options.maxUses,
        label: options.label,
      };

      const link = await this.repository.create(
        options.scopeType,
        options.scopeId || null,
        options.scopeCategory || null,
        linkOptions,
      );

      const url = this.buildUrl(link.token);

      return { success: true, link, url };
    } catch (error) {
      return shareLinkOperationFailure(error, 'Failed to create share link');
    }
  };

  readonly buildUrl = (token: string): string => {
    return `${this.baseUrl}/${token}`;
  };

  /**
   * Build web-compatible URL from token
   */
  readonly buildWebUrl = (token: string, host?: string): string => {
    const base = host ? `https://${host}` : '';
    return `${base}${WEB_BASE_URL}/${token}`;
  };

  readonly extractToken = (url: string): string | null => {
    // A link: mekstation://share/TOKEN, /share/TOKEN or a full web URL
    const webToken = url.match(/\/share\/([A-Za-z0-9_-]+)/)?.[1];
    if (webToken) {
      return webToken;
    }

    // Try bare token
    if (/^[A-Za-z0-9_-]{20,}$/.test(url)) {
      return url;
    }

    return null;
  };

  readonly redeem = async (token: string): Promise<IShareLinkRedeemResult> => {
    return this.repository.redeem(token);
  };

  readonly redeemByUrl = async (
    url: string,
  ): Promise<IShareLinkRedeemResult> => {
    const token = this.extractToken(url);
    if (!token) {
      return {
        success: false,
        error: { message: 'Invalid share URL', errorCode: 'INVALID' as const },
      };
    }
    return this.redeem(token);
  };

  readonly getById = async (id: string): Promise<IShareLink | null> => {
    return this.repository.getById(id);
  };

  /**
   * Get all active share links
   */
  readonly getActiveLinks = async (): Promise<IShareLink[]> => {
    return this.repository.getActive();
  };

  /**
   * Get all share links
   */
  readonly getAllLinks = async (): Promise<IShareLink[]> => {
    return this.repository.getAll();
  };

  /** Writes one change to a link and answers with the link as it then stands. */
  private async change(
    linkId: string,
    failure: string,
    write: () => Promise<boolean>,
  ): Promise<IShareLinkOperationResult> {
    try {
      if (!(await write())) {
        return { success: false, error: 'Share link not found' };
      }
      const link = await this.repository.getById(linkId);
      return { success: true, link: link || undefined };
    } catch (error) {
      return shareLinkOperationFailure(error, failure);
    }
  }

  readonly deactivate = (linkId: string): Promise<IShareLinkOperationResult> =>
    this.change(linkId, 'Failed to deactivate share link', () =>
      this.repository.deactivate(linkId),
    );

  readonly reactivate = (linkId: string): Promise<IShareLinkOperationResult> =>
    this.change(linkId, 'Failed to reactivate share link', () =>
      this.repository.reactivate(linkId),
    );

  readonly updateLabel = (
    linkId: string,
    label: string | null,
  ): Promise<IShareLinkOperationResult> =>
    this.change(linkId, 'Failed to update label', () =>
      this.repository.updateLabel(linkId, label),
    );

  readonly updateExpiry = (
    linkId: string,
    expiresAt: string | null,
  ): Promise<IShareLinkOperationResult> =>
    this.change(linkId, 'Failed to update expiry', () =>
      this.repository.updateExpiry(linkId, normalizeVaultExpiry(expiresAt)),
    );

  readonly updateMaxUses = (
    linkId: string,
    maxUses: number | null,
  ): Promise<IShareLinkOperationResult> =>
    this.change(linkId, 'Failed to update max uses', () =>
      this.repository.updateMaxUses(linkId, maxUses),
    );

  readonly delete = async (
    linkId: string,
  ): Promise<IShareLinkOperationResult> => {
    try {
      const deleted = await this.repository.delete(linkId);
      if (!deleted) {
        return { success: false, error: 'Share link not found' };
      }
      return { success: true };
    } catch (error) {
      return shareLinkOperationFailure(error, 'Failed to delete share link');
    }
  };

  /**
   * Check if a link is valid (not expired, not at max uses, active)
   */
  readonly isLinkValid = (link: IShareLink): boolean => {
    if (!link.isActive) {
      return false;
    }

    if (!isVaultExpiryValid(link.expiresAt)) return false;

    if (link.maxUses !== null && link.useCount >= link.maxUses) {
      return false;
    }

    return true;
  };

  /**
   * Get remaining uses for a link (null if unlimited)
   */
  readonly getRemainingUses = (link: IShareLink): number | null => {
    if (link.maxUses === null) {
      return null;
    }
    return Math.max(0, link.maxUses - link.useCount);
  };
}

const shareLinkServiceFactory: SingletonFactory<ShareLinkService> =
  createSingleton((): ShareLinkService => new ShareLinkService());

export function getShareLinkService(): ShareLinkService {
  return shareLinkServiceFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetShareLinkService(): void {
  shareLinkServiceFactory.reset();
}
