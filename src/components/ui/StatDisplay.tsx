/**
 * StatDisplay Component
 * Reusable components for displaying key-value statistics.
 */
import React from 'react';

// Single stat row
interface StatRowProps {
  label: string;
  value: React.ReactNode;
  highlight?: boolean;
  mono?: boolean;
  valueColor?: 'white' | 'amber' | 'cyan' | 'emerald' | 'red' | 'orange';
}

const valueColorClasses: Record<string, string> = {
  white: 'text-text-theme-primary',
  amber: 'text-accent',
  cyan: 'text-cyan-400',
  emerald: 'text-emerald-400',
  red: 'text-red-400',
  orange: 'text-orange-400',
};

export function StatRow({
  label,
  value,
  highlight = false,
  mono = true,
  valueColor = 'white',
}: StatRowProps): React.ReactElement {
  const valueClasses = highlight
    ? `${valueColorClasses[valueColor === 'white' ? 'emerald' : valueColor]} ${mono ? 'font-mono' : ''}`
    : `${valueColorClasses[valueColor]} ${mono ? 'font-mono' : ''}`;

  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-text-theme-secondary">{label}</span>
      <span className={`text-right ${valueClasses}`}>{value}</span>
    </div>
  );
}

// Stat list container
interface StatListProps {
  children: React.ReactNode;
  className?: string;
}

export function StatList({
  children,
  className = '',
}: StatListProps): React.ReactElement {
  return <div className={`space-y-2 ${className}`}>{children}</div>;
}

// Stats grid
interface StatGridProps {
  children: React.ReactNode;
  cols?: 2 | 3 | 4;
  className?: string;
}

export function StatGrid({
  children,
  cols = 2,
  className = '',
}: StatGridProps): React.ReactElement {
  const colClasses: Record<number, string> = {
    2: 'grid-cols-1 md:grid-cols-2',
    3: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  };

  return (
    <div className={`grid ${colClasses[cols]} gap-6 ${className}`}>
      {children}
    </div>
  );
}

/** One number with its name, and an icon for what it counts. */
export function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="bg-surface-base/50 border-border-theme-subtle flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
      <div className="min-w-0">
        <p className="text-text-theme-secondary text-sm">{label}</p>
        <p className="text-text-theme-primary text-2xl font-bold tabular-nums">
          {value}
        </p>
      </div>
      {icon && <div className="text-accent">{icon}</div>}
    </div>
  );
}
