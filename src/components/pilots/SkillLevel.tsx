import { Badge } from '@/components/ui';
import { getSkillLabel } from '@/types/pilot';

type SkillColor = 'emerald' | 'cyan' | 'amber' | 'orange' | 'red';

const TEXT_CLASSES: Record<SkillColor, string> = {
  emerald: 'text-emerald-400',
  cyan: 'text-cyan-400',
  amber: 'text-accent',
  orange: 'text-orange-400',
  red: 'text-red-400',
};

/** One colour per skill level, shared by the number and its badge. */
function skillColor(value: number): SkillColor {
  if (value <= 2) return 'emerald';
  if (value <= 3) return 'cyan';
  if (value <= 4) return 'amber';
  return value <= 5 ? 'orange' : 'red';
}

export function skillTextClass(value: number): string {
  return TEXT_CLASSES[skillColor(value)];
}

export function SkillLevelBadge({
  value,
}: {
  readonly value: number;
}): React.ReactElement {
  return (
    <Badge variant={skillColor(value)} size="sm">
      {getSkillLabel(value)}
    </Badge>
  );
}
