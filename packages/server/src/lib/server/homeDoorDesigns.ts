/**
 * The designs the host shares through the home door, held in memory. A link's
 * token is the only key to a design. Tokens are looked up by their SHA-256
 * digest, so the time a lookup takes says nothing about a token.
 */

import { createHash, randomBytes } from 'node:crypto';

const MAX_DESIGNS = 50;

export interface IShelvedDesign {
  readonly unitId: string;
  /** The saved version the file was made from. */
  readonly version: number;
  readonly name: string;
  readonly filename: string;
  /** The file as it was when shared; later saves do not change it. */
  readonly text: string;
}

export interface IDesignShelf {
  /** The design's token, or undefined when the shelf is full. */
  put(design: IShelvedDesign): string | undefined;
  take(token: string): IShelvedDesign | undefined;
  list(): { unitId: string; version: number; name: string; token: string }[];
  remove(unitId: string): void;
}

const digest = (token: string): string =>
  createHash('sha256').update(token).digest('base64');

export function createDesignShelf(): IDesignShelf {
  const shelf = new Map<string, { token: string; design: IShelvedDesign }>();
  const find = (unitId: string) =>
    Array.from(shelf.values()).find((entry) => entry.design.unitId === unitId);

  return {
    put({ unitId, version, name, filename, text }) {
      const shared = find(unitId);
      if (!shared && shelf.size >= MAX_DESIGNS) return undefined;
      const token = shared?.token ?? randomBytes(32).toString('base64url');
      shelf.set(digest(token), {
        token,
        design: { unitId, version, name, filename, text },
      });
      return token;
    },
    take: (token) => shelf.get(digest(token))?.design,
    list: () =>
      Array.from(shelf.values(), ({ token, design }) => ({
        unitId: design.unitId,
        version: design.version,
        name: design.name,
        token,
      })),
    remove(unitId) {
      const shared = find(unitId);
      if (shared) shelf.delete(digest(shared.token));
    },
  };
}
