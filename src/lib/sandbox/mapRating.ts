/**
 * Good and Bad for one generated map, as the setup page and the sandbox
 * battle's panel both offer them: their names and pictures, and how a press is
 * written.
 */
import {
  type IMapMark,
  removeMapMark,
  saveMapMark,
} from '@/lib/sandbox/mapMarks';

export const RATINGS = [
  {
    mark: 'good',
    label: 'Good',
    key: 'G',
    icon: 'thumb-up',
  },
  {
    mark: 'bad',
    label: 'Bad',
    key: 'B',
    icon: 'thumb-down',
  },
] as const;

/**
 * Writes a press of a rating: the one already given is taken away, any other
 * is kept with the note. Returns the mark that stands now, or undefined when
 * the browser did not take the change.
 */
export function rateMap(
  recipe: string,
  given: IMapMark['mark'] | undefined,
  pressed: IMapMark['mark'],
  note: string,
): { readonly mark: IMapMark['mark'] | undefined } | undefined {
  if (given === pressed)
    return removeMapMark(recipe) ? { mark: undefined } : undefined;
  return saveMapMark({ recipe, mark: pressed, ...(note && { note }) })
    ? { mark: pressed }
    : undefined;
}
