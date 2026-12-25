/**
 * Skeleton Loading Components
 * Used to prevent field stutter during hydration
 */

import React from 'react';

// Base skeleton input that matches the size of our actual inputs
export const SkeletonInput: React.FC<{
  className?: string;
  width?: string;
}> = ({ className = '', width = 'w-full' }) => (
  <div
    className={`${width} bg-surface-raised/50 border-border-theme/50 animate-pulse rounded border px-2 py-1 ${className}`}
    style={{ height: '32px' }} // Match actual input height
  >
    <div className="bg-border-theme/50 mt-1 h-4 rounded"></div>
  </div>
);

// Skeleton select dropdown
export const SkeletonSelect: React.FC<{
  className?: string;
  width?: string;
}> = ({ className = '', width = 'w-full' }) => (
  <div
    className={`${width} bg-surface-raised/50 border-border-theme/50 animate-pulse rounded border px-2 py-1 ${className}`}
    style={{ height: '32px' }}
  >
    <div className="bg-border-theme/50 mt-1 h-4 rounded"></div>
  </div>
);

// Skeleton text display (for calculated values)
export const SkeletonText: React.FC<{ className?: string; width?: string }> = ({
  className = '',
  width = 'w-16',
}) => (
  <div
    className={`${width} bg-surface-raised/50 border-border-theme/50 animate-pulse rounded border px-2 py-1 ${className}`}
    style={{ height: '32px' }}
  >
    <div className="bg-border-theme/50 mt-1 h-4 rounded"></div>
  </div>
);

// Compound skeleton for form sections
export const SkeletonFormSection: React.FC<{
  title: string;
  children: React.ReactNode;
  className?: string;
}> = ({ title, children, className = '' }) => (
  <div
    className={`bg-surface-base border-border-theme-subtle rounded-lg border p-4 ${className}`}
  >
    <h3 className="text-text-theme-primary mb-3 text-sm font-medium">
      {title}
    </h3>
    {children}
  </div>
);
