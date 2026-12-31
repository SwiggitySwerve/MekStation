/**
 * The player's own judgement of generated maps, kept in this browser: the
 * newest 500, the newest last. Storage that cannot be read holds none.
 */
import { z } from 'zod';

/** One map's mark. */
export interface IMapMark {
  /** `recipeText` of the map. */
  readonly recipe: string;
  readonly mark: 'good' | 'bad';
  readonly note?: string;
}

/** How long a note may be. */
export const NOTE_LENGTH = 200;
const KEPT = 500;
const STORAGE_KEY = 'mekstation.sandbox.marks';

const marksSchema: z.ZodType<IMapMark[]> = z.array(
  z.strictObject({
    recipe: z.string().min(1),
    mark: z.enum(['good', 'bad']),
    note: z.string().max(NOTE_LENGTH).optional(),
  }),
);

function readMarks(): IMapMark[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const parsed = marksSchema.safeParse(JSON.parse(stored ?? '[]'));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/**
 * Writes all marks but the one of `recipe`, with `mark` as the newest. False
 * when the browser did not take them.
 */
function write(recipe: string, mark?: IMapMark): boolean {
  const marks = readMarks().filter((other) => other.recipe !== recipe);
  if (mark) marks.push(mark);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(marks.slice(-KEPT)));
    return true;
  } catch {
    // A full or blocked storage keeps no mark.
    return false;
  }
}

export const readMapMark = (recipe: string): IMapMark | undefined =>
  readMarks().find((mark) => mark.recipe === recipe);

/** How many maps have a mark. */
export const countMapMarks = (): number => readMarks().length;

export const saveMapMark = (mark: IMapMark): boolean =>
  write(mark.recipe, mark);

export const removeMapMark = (recipe: string): boolean => write(recipe);
