import { randomBytes } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';

import type { IPageDataResult, IPageDataStart } from '../../types/BaseTypes';

/** Holds only page data on its way to an export; emptied at every start. */
const FOLDER = 'page-data';
/** Bytes a page is given at a time. */
const PART_SIZE = 1 << 20;

/** SQLite's own number for a full disk. */
const SQLITE_FULL = 13;

/** SQLite's number for what went wrong, without its finer detail. */
export function sqliteCode(error: unknown): number | null {
  const { errcode } = (error ?? {}) as { errcode?: unknown };
  return typeof errcode === 'number' ? errcode & 0xff : null;
}

export function isDiskFull(error: unknown): boolean {
  const { code } = (error ?? {}) as { code?: unknown };
  return code === 'ENOSPC' || sqliteCode(error) === SQLITE_FULL;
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
 * in parts, because a long history does not fit in one text.
 *
 * Exports and imports both pass through here, and share files after it. So
 * one copy runs at a time, from its first part until it was used, whichever
 * page asks.
 */
export class PageDataFile {
  private readonly folder: string;
  private running = false;
  private closed = false;
  /** The copy that still takes parts. */
  private current: { readonly page: number; readonly file: string } | null =
    null;

  constructor(userDataPath: string) {
    this.folder = path.join(userDataPath, FOLDER);
  }

  /** True while an export or import runs. */
  get busy(): boolean {
    return this.running || this.closed;
  }

  /** The app restarts, which would cut off any further copy. */
  close(): void {
    this.closed = true;
  }

  /** Removes what a crash left behind. */
  async clear(): Promise<void> {
    await fs.rm(this.folder, { recursive: true, force: true });
  }

  async begin(page: number): Promise<IPageDataStart> {
    if (this.busy) return { busy: true };
    this.running = true;
    const name = `${randomBytes(4).toString('hex')}.json`;
    const file = path.join(this.folder, name);
    this.current = { page, file };
    return this.attempt(page, async () => {
      await fs.mkdir(this.folder, { recursive: true, mode: 0o700 });
      await fs.writeFile(file, '', { flag: 'wx', mode: 0o600 });
    });
  }

  /** A part that cannot be stored takes all before it along. */
  add(page: number, part: unknown): Promise<IPageDataResult> {
    return this.attempt(page, async () => {
      if (this.current?.page !== page || typeof part !== 'string') {
        throw new Error('The page data could not be read.');
      }
      await fs.appendFile(this.current.file, part);
    });
  }

  /** Gives up the page's copy, unless it is in use already. */
  async drop(page: number): Promise<void> {
    const { current } = this;
    if (current?.page !== page) return;
    this.current = null;
    await this.release(current.file);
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
      await this.release(current.file);
    }
  }

  private async attempt(
    page: number,
    step: () => Promise<void>,
  ): Promise<IPageDataResult> {
    try {
      await step();
      return { success: true };
    } catch (error) {
      console.error('Page data could not be stored:', error);
      await this.drop(page);
      return { success: false, error: failureText(error) };
    }
  }

  private async release(file: string): Promise<void> {
    try {
      await fs.rm(file, { force: true });
    } catch (error) {
      // The next start empties the folder.
      console.error('Page data could not be removed:', error);
    } finally {
      this.running = false;
    }
  }
}
