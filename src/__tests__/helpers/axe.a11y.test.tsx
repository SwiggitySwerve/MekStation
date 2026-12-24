/**
 * The axe helper reports violations, accepts clean markup and refuses input it
 * could not check.
 */
import { render } from '@testing-library/react';

import { axe } from './axe';

describe('axe helper', () => {
  it('fails on a violation, naming the rule and the element', async () => {
    const { container } = render(<img src="map.png" />);
    const results = await axe(container);

    expect(() => expect(results).toHaveNoViolations()).toThrow(
      /image-alt[\s\S]*<img src="map\.png">/,
    );
    expect(results).not.toHaveNoViolations();
  });

  it('passes a labelled button, without running the colour rules', async () => {
    const { container } = render(<button type="button">Save</button>);
    const results = await axe(container);

    expect(results).toHaveNoViolations();
    expect(() => expect(results).not.toHaveNoViolations()).toThrow(
      'found none',
    );
    expect(
      [...results.passes, ...results.incomplete, ...results.inapplicable].map(
        (rule) => rule.id,
      ),
    ).not.toContain('color-contrast');
  });

  it('rejects an element that is not in the document', async () => {
    await expect(axe(document.createElement('img'))).rejects.toThrow(
      'not in the document',
    );
  });

  it('throws on a value that holds no violations list', () => {
    expect(() => expect({}).toHaveNoViolations()).toThrow('violations list');
  });
});
