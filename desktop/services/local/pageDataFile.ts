import { randomBytes } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';

import type { IPageDataResult } from '../../types/BaseTypes';

/** Holds only page data on its way to an export; emptied at every start. */
const FOLDER = 'page-data';
/** Bytes a page is given at a time. */
const PART_SIZE = 1 << 20;

/** SQLite's own number for a full disk. */
const SQLITE_FULL = 13;

export function isDiskFull(error: unknown): boolean {
  const { code, errcode } = (error ?? {}) as {
    code?: unknown;
    errcode?: unknown;
  };
  return code === 'ENOSPC' || errcode === SQLITE_FULL;
}

/**
 * Why something failed, in words for the player; the raw text of the system
 * belongs in the log. `target` is the file the player chose to write.
 */
export function failureText(error: unknown, target?: string): string {
  if (isDiskFull(error)) return 'The disk is full.';
  const { code, path: file, syscall } = (error ?? {}) as NodeJS.ErrnoException;
  if (syscall && target && file?.startsWith(target)) {
    return 'MekStation cannot write there. Choose another folder.';
  }
  if (syscall || code === 'ERR_SQLITE_ERROR') {
    return 'MekStation could not use one of its files. Restart MekStation and try again.';
  }
  return error instanceof Error ? error.message : String(error);
}

/** The bytes of a file from `at` on; none at its end. */
export async function readFilePart(
  file: string,
  at: number,
): Promise<Uint8Array> {
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(
      Buffer.alloc(PART_SIZE),
      0,
      PART_SIZE,
      at,
    );
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Gathers what a page keeps in browser storage in a file. The page sends it
 * in parts, because a long history does not fit in one text. One page sends
 * at a time; the last to begin wins.
 */
export class PageDataFile {
  private readonly folder: string;
  private current: { readonly page: number; readonly file: string } | null =
    null;

  constructor(userDataPath: string) {
    this.folder = path.join(userDataPath, FOLDER);
  }

  /** Removes what a crash left behind. */
  async clear(): Promise<void> {
    await fs.rm(this.folder, { recursive: true, force: true });
  }

  begin(page: number): Promise<IPageDataResult> {
    return this.attempt(async () => {
      await this.discard();
      await fs.mkdir(this.folder, { recursive: true, mode: 0o700 });
      const name = `${randomBytes(4).toString('hex')}.json`;
      const file = path.join(this.folder, name);
      await fs.writeFile(file, '', { flag: 'wx', mode: 0o600 });
      this.current = { page, file };
    });
  }

  /** A part that cannot be stored takes all before it along. */
  add(page: number, part: unknown): Promise<IPageDataResult> {
    return this.attempt(async () => {
      if (this.current?.page !== page) {
        throw new Error('Another MekStation window started an export.');
      }
      try {
        if (typeof part !== 'string') {
          throw new Error('The page data could not be read.');
        }
        await fs.appendFile(this.current.file, part);
      } catch (error) {
        await this.drop(page);
        throw error;
      }
    });
  }

  async drop(page: number): Promise<void> {
    if (this.current?.page === page) await this.discard();
  }

  /** Runs `action` with the page's file, or null, and removes it after. */
  async use<T>(
    page: number,
    action: (file: string | null) => Promise<T>,
  ): Promise<T> {
    const { current } = this;
    if (current?.page !== page) return action(null);
    this.current = null;
    try {
      return await action(current.file);
    } finally {
      await fs.rm(current.file, { force: true });
    }
  }

  private async attempt(step: () => Promise<void>): Promise<IPageDataResult> {
    try {
      await step();
      return { success: true };
    } catch (error) {
      console.error('Page data could not be stored:', error);
      return { success: false, error: failureText(error) };
    }
  }

  private async discard(): Promise<void> {
    const { current } = this;
    this.current = null;
    if (current) await fs.rm(current.file, { force: true });
  }
}
