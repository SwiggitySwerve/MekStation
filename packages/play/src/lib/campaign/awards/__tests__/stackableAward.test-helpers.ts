/**
 * The award catalog with `first-blood` marked stackable, which no catalog award
 * is today. Load it from inside a `jest.mock` factory for the catalog module.
 */
export function catalogWithStackableFirstBlood(): typeof import('@/types/award/AwardCatalog') {
  const actual = jest.requireActual<
    typeof import('@/types/award/AwardCatalog')
  >('@/types/award/AwardCatalog');
  return {
    ...actual,
    getAutoGrantableAwards: () =>
      actual.getAutoGrantableAwards().map((award) =>
        award.id === 'first-blood'
          ? {
              ...award,
              autoGrantCriteria: {
                ...award.autoGrantCriteria!,
                stackable: true,
              },
            }
          : award,
      ),
  };
}
