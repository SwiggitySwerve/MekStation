/**
 * What each rating of a planet adds to the roll to find a part, one number on
 * the Options page each. MekHQ e7adc2c6f CampaignOptions.java:120-136; there
 * and here nothing is found on a planet rated F in industry or output or with
 * no technology left, so those have no number.
 */
export const PLANET_RATINGS = [
  { id: 'TechAdvanced', label: 'Advanced Technology', adds: -2 },
  { id: 'TechA', label: 'Technology A', adds: -1 },
  { id: 'TechB', label: 'Technology B', adds: 0 },
  { id: 'TechC', label: 'Technology C', adds: 1 },
  { id: 'TechD', label: 'Technology D', adds: 2 },
  { id: 'TechF', label: 'Technology F', adds: 8 },
  { id: 'IndustryA', label: 'Industry A', adds: 0 },
  { id: 'IndustryB', label: 'Industry B', adds: 0 },
  { id: 'IndustryC', label: 'Industry C', adds: 0 },
  { id: 'IndustryD', label: 'Industry D', adds: 0 },
  { id: 'OutputA', label: 'Output A', adds: -1 },
  { id: 'OutputB', label: 'Output B', adds: 0 },
  { id: 'OutputC', label: 'Output C', adds: 1 },
  { id: 'OutputD', label: 'Output D', adds: 2 },
] as const;

export type PlanetRatingId = (typeof PLANET_RATINGS)[number]['id'];
