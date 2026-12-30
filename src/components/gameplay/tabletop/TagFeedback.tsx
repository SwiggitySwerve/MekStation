import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { ICON_SIZES } from '@/components/ui/SvgIcon';

export function damageColor(structure: boolean): string {
  return structure ? '#ffb454' : '#ff7878';
}

interface ITagFeedback {
  readonly damage: string;
  readonly structure: boolean;
  readonly killed: boolean;
  readonly shutdown: boolean;
  readonly unconscious: boolean;
}

export type Feedback = ReadonlyMap<string, ITagFeedback>;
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
  { damage, structure, killed, shutdown, unconscious }: ITagFeedback,
): boolean {
  const publish = useContext(PublishTagFeedback);
  useLayoutEffect(() => {
    if (
      !publish ||
      !unitId ||
      (!damage && !killed && !shutdown && !unconscious)
    )
      return;
    publish((current) =>
      new Map(current).set(unitId, {
        damage,
        structure,
        killed,
        shutdown,
        unconscious,
      }),
    );
    return () =>
      publish((current) => {
        const next = new Map(current);
        next.delete(unitId);
        return next;
      });
  }, [publish, unitId, damage, structure, killed, shutdown, unconscious]);
  return !!publish && !!unitId;
}

const STATUS_PITCH = ICON_SIZES.inline + 2;
const STATUS_SIGNS = [
  { state: 'shutdown', icon: 'power', label: 'Powered down' },
  { state: 'unconscious', icon: 'unconscious', label: 'Pilot unconscious' },
] as const;

export function statusSigns(
  value?: ITagFeedback,
): readonly (typeof STATUS_SIGNS)[number][] {
  return STATUS_SIGNS.filter((sign) => value?.[sign.state]);
}

export function statusWidth(value?: ITagFeedback): number {
  return statusSigns(value).length * STATUS_PITCH;
}

export function StatusIcons({
  value,
  right,
  height,
}: {
  readonly value: ITagFeedback;
  readonly right: number;
  readonly height: number;
}): React.ReactElement {
  const signs = statusSigns(value);
  return (
    <>
      {signs.map(({ icon, label }, index) => (
        <AppIcon
          key={icon}
          name={icon}
          label={label}
          size="inline"
          x={right - (signs.length - index) * STATUS_PITCH + 2}
          y={(height - ICON_SIZES.inline) / 2}
          color="#fbbf24"
        />
      ))}
    </>
  );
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
