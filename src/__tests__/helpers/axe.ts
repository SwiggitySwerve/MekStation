/**
 * Accessibility checks for Jest on axe-core: `axe` scans an element in the
 * document, and `toHaveNoViolations` fails with every violation the scan found.
 */
import axeCore, { type AxeResults, type RunOptions } from 'axe-core';

// jsdom lays nothing out, so the colour rules cannot judge it: turn them off.
axeCore.configure({
  rules: axeCore
    .getRules(['cat.color'])
    .map(({ ruleId }) => ({ id: ruleId, enabled: false })),
});

/** Runs axe on an element. Rejects a detached one, which axe would not check. */
export async function axe(
  element: Element,
  options: RunOptions = {},
): Promise<AxeResults> {
  if (!document.body.contains(element)) {
    throw new Error('axe: the element is not in the document');
  }
  return axeCore.run(element, options);
}

/** Matcher map for `expect.extend`. */
export const toHaveNoViolations = {
  /** Passes on an empty violations list; otherwise lists each failing node. */
  toHaveNoViolations(
    this: jest.MatcherContext,
    { violations }: Partial<AxeResults>,
  ): jest.CustomMatcherResult {
    if (!violations) {
      throw new Error('toHaveNoViolations: the value has no violations list');
    }
    const report = violations.map(({ id, help, helpUrl, nodes }) =>
      [
        `${help} (${id})`,
        helpUrl,
        ...nodes.map(({ target, html, failureSummary }) =>
          [target.join(', '), html, failureSummary].join('\n'),
        ),
      ].join('\n\n'),
    );
    return {
      pass: violations.length === 0,
      message: () =>
        `${this.utils.matcherHint('.toHaveNoViolations')}\n\n` +
        (report.join('\n\n') || 'Expected violations, found none'),
    };
  },
};

declare global {
  namespace jest {
    interface Matchers<R> {
      toHaveNoViolations(): R;
    }
  }
}
