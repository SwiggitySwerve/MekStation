import * as battleSheets from './battleSheets';

const sheets = Object.values(battleSheets);
const joined = new Map<string, string | undefined>();

/**
 * The class names of the battle screen. A sheet can name a part of another
 * one, such as `.battle` around it, so an element gets the names of every sheet
 * that knows it.
 */
export const battleStyles = new Proxy<Readonly<Record<string, string>>>(
  {},
  {
    get: (_none, key) => {
      const name = String(key);
      if (!joined.has(name)) {
        const known = sheets.map((sheet) => sheet[name]).filter(Boolean);
        joined.set(
          name,
          known.length ? [...new Set(known)].join(' ') : undefined,
        );
      }
      return joined.get(name);
    },
  },
);
