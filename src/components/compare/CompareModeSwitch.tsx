/**
 * Switch between stock catalog comparison and saved-design comparison. Two
 * equal segments with short labels, so both fit side by side at 320px.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import Link from 'next/link';

const MODES = [
  { mode: 'catalog', href: '/compare', label: 'Stock Units' },
  { mode: 'design', href: '/compare?mode=design', label: 'Saved Design' },
] as const;

export function CompareModeSwitch({
  mode,
  className = 'mb-4',
}: {
  mode: (typeof MODES)[number]['mode'];
  className?: string;
}): React.ReactElement {
  return (
    <nav
      aria-label="Comparison mode"
      className={`grid grid-cols-2 gap-1 sm:w-fit ${className}`}
    >
      {MODES.map((entry) => {
        const current = entry.mode === mode;
        return (
          <Link
            key={entry.mode}
            href={entry.href}
            aria-current={current ? 'page' : undefined}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-lg border px-2 text-center text-sm leading-tight font-medium [overflow-wrap:anywhere] transition-colors ${
              current
                ? 'bg-accent text-on-accent border-transparent'
                : 'border-border-theme text-text-theme-secondary hover:bg-surface-raised/50'
            }`}
          >
            {entry.label}
          </Link>
        );
      })}
    </nav>
  );
}
