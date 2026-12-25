import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';

export interface IHeldReads {
  /** The unit files asked for, in the order they were asked for. */
  readonly asked: string[];
  /** The most unit files that were waiting for an answer at one time. */
  mostWaiting: number;
}

interface IWaitingRead {
  readonly file: string;
  readonly answer: () => void;
}

/**
 * Serves the published catalog, but answers unit files only when nothing more
 * is being asked for, first or last asked first. `broken` files fail instead.
 */
export function holdCatalogReads(
  order: 'first' | 'last',
  broken: readonly string[] = [],
): IHeldReads {
  const reads: IHeldReads = { asked: [], mostWaiting: 0 };
  const waiting: IWaitingRead[] = [];
  let scheduled = false;
  const answerOne = (): void => {
    scheduled = false;
    reads.mostWaiting = Math.max(reads.mostWaiting, waiting.length);
    const next = order === 'first' ? waiting.shift() : waiting.pop();
    next?.answer();
    schedule();
  };
  const schedule = (): void => {
    if (scheduled || waiting.length === 0) return;
    scheduled = true;
    setTimeout(answerOne, 0);
  };
  installCatalogJsonReader((path) => {
    const json = (): unknown =>
      JSON.parse(readFileSync(join(process.cwd(), 'public', path), 'utf8'));
    if (path.endsWith('/index.json')) return Promise.resolve(json());
    const file = path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
    reads.asked.push(file);
    return new Promise((resolve, reject) => {
      waiting.push({
        file,
        answer: () =>
          broken.includes(file)
            ? reject(new Error(`${file} is unreadable`))
            : resolve(json()),
      });
      schedule();
    });
  });
  return reads;
}
