import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

export function damageColor(structure: boolean): string {
  return structure ? '#ffb454' : '#ff7878';
}

interface ITagFeedback {
  readonly damage: string;
  readonly structure: boolean;
  readonly killed: boolean;
}

type Feedback = ReadonlyMap<string, ITagFeedback>;
export const TagFeedback = createContext<Feedback>(new Map());
export const PublishTagFeedback = createContext<React.Dispatch<
  React.SetStateAction<Feedback>
> | null>(null);

/** The token owns witnessed events and dwell times. Only the plate layer needs
 * to render again when a reading expires. Each map has its own readings. */
export function TagFeedbackProvider({
  children,
  enabled,
}: React.PropsWithChildren<{ readonly enabled: boolean }>): React.ReactElement {
  const [values, setValues] = useState<Feedback>(new Map());
  return (
    <PublishTagFeedback.Provider value={enabled ? setValues : null}>
      <TagFeedback.Provider value={values}>{children}</TagFeedback.Provider>
    </PublishTagFeedback.Provider>
  );
}

export function useTagFeedback(
  unitId: string | undefined,
  { damage, structure, killed }: ITagFeedback,
): boolean {
  const publish = useContext(PublishTagFeedback);
  useLayoutEffect(() => {
    if (!publish || !unitId || (!damage && !killed)) return;
    publish((current) =>
      new Map(current).set(unitId, { damage, structure, killed }),
    );
    return () =>
      publish((current) => {
        const next = new Map(current);
        next.delete(unitId);
        return next;
      });
  }, [publish, unitId, damage, structure, killed]);
  return !!publish && !!unitId;
}

const PILOT_LOSS = ' Pilot killed';

export function feedbackText(value?: ITagFeedback): string {
  return (
    (value?.damage ? ' ' + value.damage : '') +
    (value?.killed ? PILOT_LOSS : '')
  );
}

export function FeedbackText({
  value,
}: {
  readonly value?: ITagFeedback;
}): React.ReactElement {
  return (
    <>
      {value?.damage && (
        <tspan
          data-testid="damage-floater-entry"
          fill={damageColor(value.structure)}
        >
          {' '}
          {value.damage}
        </tspan>
      )}
      {value?.killed && <tspan fill="#ff7878">{PILOT_LOSS}</tspan>}
    </>
  );
}
