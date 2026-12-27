/** The source-mass facts that can say why a mass is incomplete. */
interface ISourceMassGapFacts {
  readonly unavailable?: string;
  readonly quantityGaps?: {
    readonly weightDesign?: string;
    readonly weightRounded?: string;
  };
  readonly termGaps?: Readonly<Record<string, string>>;
  readonly unresolved?: readonly string[];
}

/** Why a source mass is incomplete: each reason once, in this order. */
export function sourceMassGapReasons(mass: ISourceMassGapFacts): string[] {
  return [
    ...new Set(
      [
        mass.unavailable,
        mass.quantityGaps?.weightDesign,
        mass.quantityGaps?.weightRounded,
        ...Object.values(mass.termGaps ?? {}),
        ...(mass.unresolved ?? []),
      ].filter((reason): reason is string => Boolean(reason)),
    ),
  ];
}
