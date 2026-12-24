/** What the Options page searches and filters by. */
import type {
  ICampaignOptionState,
  OptionSubject,
} from '@/types/campaign/options/workingOptions';

export interface IOptionFilters {
  readonly search: string;
  readonly show: 'all' | 'changed';
  readonly tech: '' | Extract<OptionSubject, 'innerSphere' | 'clan' | 'mixed'>;
  readonly kind: '' | Extract<OptionSubject, 'units' | 'equipment'>;
}

export const NO_FILTERS: IOptionFilters = {
  search: '',
  show: 'all',
  tech: '',
  kind: '',
};

export const isFiltering = ({
  search,
  show,
  tech,
  kind,
}: IOptionFilters): boolean =>
  search.trim() !== '' || show !== 'all' || tech !== '' || kind !== '';

/** Whether every word of the search stands somewhere in the text. */
export function matchesSearch(search: string, text: string): boolean {
  const within = text.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => within.includes(word));
}

export function matchesFilters(
  field: ICampaignOptionState,
  { search, show, tech, kind }: IOptionFilters,
): boolean {
  return (
    matchesSearch(search, `${field.meta.label} ${field.meta.description}`) &&
    (show === 'all' || !field.isDefault) &&
    (tech === '' || field.about.includes(tech)) &&
    (kind === '' || field.about.includes(kind))
  );
}
