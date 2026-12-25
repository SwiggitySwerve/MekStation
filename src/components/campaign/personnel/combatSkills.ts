/** Gunnery and Piloting as one line, wherever a person of a campaign is listed. */
export const combatSkillsLine = ({
  gunnery,
  piloting,
}: {
  readonly gunnery?: number;
  readonly piloting?: number;
}): string =>
  gunnery === undefined || piloting === undefined
    ? 'Skills unknown'
    : `Gunnery ${gunnery} · Piloting ${piloting}`;
