import {
  HIDDEN_INFORMATION_OPTIONS,
  hiddenInformationOf,
  hiddenInformationSummary,
} from '../hiddenInformation';

describe('the Hidden Information setting', () => {
  it.each(HIDDEN_INFORMATION_OPTIONS)(
    'stores "$label" and says it again in the lobby',
    ({ value, label }) => {
      const stored = hiddenInformationOf(value);
      expect(stored).toEqual(
        value ? { fogOfWar: true, fogDetail: value } : { fogOfWar: false },
      );
      expect(hiddenInformationSummary(stored)).toBe(
        value ? `Hidden Information, ${label.replace('On: ', '')}` : undefined,
      );
    },
  );

  it('is off for a value it does not know', () => {
    expect(hiddenInformationOf('everything')).toEqual({ fogOfWar: false });
  });

  it('reads a match from before the choice as the full reveal', () => {
    expect(hiddenInformationSummary({ fogOfWar: true })).toContain(
      'Everything About Units You Find',
    );
  });
});
