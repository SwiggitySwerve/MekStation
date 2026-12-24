/**
 * Saved-design version history: the list, one older version, and restoring.
 * The server owns what each version holds and what a restore writes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  customUnitApiService,
  type IVersionWithData,
} from '@/services/units/CustomUnitApiService';
import {
  DEFAULT_CUSTOM_UNIT_METADATA,
  getSavedUnitWeightClassFromData,
  projectCustomUnitMetadata,
} from '@/services/units/customUnitMetadata';
import { type RulesLevel } from '@/types/enums/RulesLevel';
import { type TechBase } from '@/types/enums/TechBase';
import { type WeightClass } from '@/types/enums/WeightClass';
import {
  type IVersionMetadata,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { logger } from '@/utils/logger';

export type VersionLoad<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly value: T };

export interface IKeyedLoad<T> {
  readonly state: VersionLoad<T>;
  readonly retry: () => void;
}

/**
 * Runs `load` again whenever `key` or a retry changes it, and drops the answer
 * to any earlier request. A null key loads nothing.
 */
function useKeyedLoad<T>(
  key: string | null,
  load: () => Promise<T>,
): IKeyedLoad<T> {
  const [attempt, setAttempt] = useState(0);
  const request = key === null ? null : `${key}:${attempt}`;
  const [answer, setAnswer] = useState<{
    readonly request: string;
    readonly state: VersionLoad<T>;
  } | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (request === null) return;
    let live = true;
    loadRef.current().then(
      (value) => {
        if (live) setAnswer({ request, state: { status: 'ready', value } });
      },
      (error: unknown) => {
        logger.error('Failed to load saved design versions:', error);
        if (live) setAnswer({ request, state: { status: 'error' } });
      },
    );
    return () => {
      live = false;
    };
  }, [request]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return {
    // An answer to another request never shows, not even for one render.
    state: answer?.request === request ? answer.state : { status: 'loading' },
    retry,
  };
}

/**
 * Newest first. Waits for the design's `currentVersion`, which is in the key so
 * a restore reloads the list.
 */
export function useVersionHistory(
  unitId: string,
  currentVersion: number | undefined,
): IKeyedLoad<readonly IVersionMetadata[]> {
  return useKeyedLoad<readonly IVersionMetadata[]>(
    currentVersion === undefined ? null : `${unitId}:${currentVersion}`,
    async () => {
      const versions = await customUnitApiService.getVersionHistory(unitId);
      if (!Array.isArray(versions)) throw new Error('No version list');
      return versions;
    },
  );
}

/** One saved version's data; `value` is null when the history has no such one. */
function useSavedVersion(
  unitId: string,
  version: number | null,
): IKeyedLoad<IVersionWithData | null> {
  return useKeyedLoad<IVersionWithData | null>(
    version === null ? null : `${unitId}:${version}`,
    async () => {
      if (version === null) return null;
      const saved = await customUnitApiService.getVersion(unitId, version);
      if (saved && saved.version !== version) {
        throw new Error('The library returned a different version');
      }
      return saved;
    },
  );
}

/** The fields of a library record that differ from one version to another. */
export interface IVersionedDesign {
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly era: string;
  readonly rulesLevel: RulesLevel;
  readonly unitType: string;
  readonly weightClass: WeightClass;
  readonly currentVersion: number;
  readonly updatedAt: string;
  readonly data: string;
  readonly parsedData: Record<string, unknown>;
}

/**
 * The design as one saved version held it. The library row keeps the name; a
 * fact the version does not record is filled as the server fills it on save.
 * Null when the version's data cannot be shown.
 */
function designAtVersion<T extends IVersionedDesign>(
  design: T,
  saved: IVersionWithData,
): T | null {
  const parsedData: Record<string, unknown> = saved.data;
  const projected = projectCustomUnitMetadata(
    parsedData,
    saved.version === 1 ? DEFAULT_CUSTOM_UNIT_METADATA : design,
  );
  if (!projected.success) return null;
  const { tonnage, techBase, era, rulesLevel, unitType } = projected.data;
  try {
    return {
      ...design,
      tonnage,
      techBase: techBase as TechBase,
      era,
      rulesLevel: rulesLevel as RulesLevel,
      unitType,
      weightClass: getSavedUnitWeightClassFromData(
        tonnage,
        unitType,
        parsedData,
      ),
      currentVersion: saved.version,
      updatedAt: saved.savedAt,
      data: JSON.stringify(parsedData),
      parsedData,
    };
  } catch (error) {
    logger.error('Failed to show a saved version:', error);
    return null;
  }
}

/** `?version=`: null when absent, `invalid` unless it is a version number. */
function readRequestedVersion(
  raw: string | string[] | undefined,
): number | 'invalid' | null {
  if (raw === undefined) return null;
  const parsed = Number(raw);
  return typeof raw === 'string' &&
    /^\d+$/.test(raw) &&
    isSavedDesignVersion(parsed)
    ? parsed
    : 'invalid';
}

export interface IViewedVersion<T> {
  /** The link asks for something other than the current version. */
  readonly isOldVersion: boolean;
  /** That version's number, when the link names one. */
  readonly oldVersion: number | null;
  /** What the page shows; null while an old version is loading or unavailable. */
  readonly shown: T | null;
  readonly status: 'loading' | 'error' | 'missing' | 'ready';
  readonly retry: () => void;
}

/** Which version of `design` the `?version=` link asks the page to show. */
export function useViewedVersion<T extends IVersionedDesign>(
  unitId: string,
  design: T | null,
  query: string | string[] | undefined,
): IViewedVersion<T> {
  const requested = readRequestedVersion(query);
  const oldVersion =
    design &&
    typeof requested === 'number' &&
    requested !== design.currentVersion
      ? requested
      : null;
  const { state, retry } = useSavedVersion(unitId, oldVersion);
  const isOldVersion = requested === 'invalid' || oldVersion !== null;
  const shown = !isOldVersion
    ? design
    : design && state.status === 'ready' && state.value
      ? designAtVersion(design, state.value)
      : null;
  const status =
    requested === 'invalid' || (state.status === 'ready' && !state.value)
      ? 'missing'
      : state.status === 'loading'
        ? 'loading'
        : shown
          ? 'ready'
          : 'error';
  return { isOldVersion, oldVersion, shown, status, retry };
}

export interface IRestoreVersion {
  /** The version awaiting confirmation. */
  readonly target: number | null;
  readonly busy: boolean;
  readonly error: string | null;
  /** What the last restore did. */
  readonly outcome: string | null;
  readonly ask: (version: number) => void;
  readonly cancel: () => void;
  readonly confirm: () => Promise<void>;
}

/**
 * The confirm-then-restore flow. `currentVersion` is the one the page shows;
 * a design saved since is not restored over. `reload` reloads the page's
 * design, after a restore and after that refusal; the confirm stays busy until
 * it settles, and a second confirm meanwhile does nothing.
 */
export function useRestoreVersion(
  unitId: string,
  currentVersion: number | undefined,
  reload: () => Promise<void>,
): IRestoreVersion {
  const [target, setTarget] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const running = useRef(false);

  const ask = (version: number) => {
    setError(null);
    setOutcome(null);
    setTarget(version);
  };
  const cancel = () => {
    if (!running.current) setTarget(null);
  };
  const confirm = async () => {
    if (running.current || target === null || currentVersion === undefined) {
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      // Loaded on use, so the unit page does not carry the editor's serializers.
      const { restoreLibraryVersion } =
        await import('@/components/customizer/tabs/unitLibrarySave');
      const result = await restoreLibraryVersion(
        unitId,
        target,
        currentVersion,
      );
      if (!result.success) {
        const { errorCode, message, currentVersion: newer } = result.error;
        if (errorCode !== UnitErrorCode.VERSION_CONFLICT) {
          setError(message);
          return;
        }
        const refused = `This design was saved as version ${newer} after you opened it, so nothing was restored.`;
        try {
          await reload();
          setError(`${refused} The page now shows version ${newer}.`);
        } catch (reloadError) {
          logger.error('Failed to reload a newer design:', reloadError);
          setError(`${refused} Reload the page to see it.`);
        }
        return;
      }
      const made = result.data.version;
      try {
        await reload();
        setOutcome(`Version ${target} was restored as version ${made}.`);
      } catch (reloadError) {
        logger.error('Failed to reload a restored design:', reloadError);
        setOutcome(
          `Version ${target} was restored as version ${made}. Reload the page to see it.`,
        );
      }
      setTarget(null);
    } catch (requestError) {
      logger.error('Failed to restore a saved design:', requestError);
      setError(
        'The restore could not be confirmed. Reload the page and check the history before trying again.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { target, busy, error, outcome, ask, cancel, confirm };
}
