import * as battleSheets from './battleSheets';

const sheets = Object.values(battleSheets);

/**
 * The class names of the battle screen. A sheet can name a part of another
 * one, such as `.battle` around it, so an element gets the names of every sheet
 * that knows it.
 */
export const battleStyles = new Proxy<Readonly<Record<string, string>>>(
  {},
  {
    get: (_none, name) => {
      const known = sheets.map((sheet) => sheet[String(name)]).filter(Boolean);
      return known.length ? [...new Set(known)].join(' ') : undefined;
    },
  },
);
