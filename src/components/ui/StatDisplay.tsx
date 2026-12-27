import React from 'react';

// Single stat row
interface StatRowProps {
  label: string;
  value: React.ReactNode;
  highlight?: boolean;
  mono?: boolean;
}

export function StatRow({
  label,
  value,
  highlight = false,
  mono = true,
}: StatRowProps): React.ReactElement {
  const valueClasses = `${highlight ? 'text-emerald-400' : 'text-text-theme-primary'} ${mono ? 'font-mono' : ''}`;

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
