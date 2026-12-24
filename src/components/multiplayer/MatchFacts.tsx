import { Fragment } from 'react';

/** What was set up for a match, in one line: "4 vs 4 · Map Radius 8 Hexes". */
export function MatchFacts({
  facts,
}: {
  readonly facts: readonly string[];
}): React.ReactElement {
  return (
    // Balanced lines: a narrow screen must not leave one fact on its own.
    <p
      data-testid="match-setup"
      className="text-text-theme-primary text-sm text-balance"
    >
      {facts.map((fact, index) => (
        <Fragment key={fact}>
          {index > 0 && ' '}
          <span className="whitespace-nowrap">
            {fact}
            {index < facts.length - 1 && ' ·'}
          </span>
        </Fragment>
      ))}
    </p>
  );
}
