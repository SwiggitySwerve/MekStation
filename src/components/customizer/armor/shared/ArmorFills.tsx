/**
 * Armor Fill Styles and Gradients
 *
 * SVG definitions for various fill styles used by armor diagrams.
 */

import React from 'react';

/**
 * SVG Definitions for gradient fills
 */
export function GradientDefs(): React.ReactElement {
  return (
    <defs>
      {/* Solid status gradients */}
      <linearGradient
        id="armor-gradient-healthy"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#4ade80" />
        <stop offset="100%" stopColor="#16a34a" />
      </linearGradient>

      <linearGradient
        id="armor-gradient-moderate"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#fde047" />
        <stop offset="100%" stopColor="#ca8a04" />
      </linearGradient>

      <linearGradient id="armor-gradient-low" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#fb923c" />
        <stop offset="100%" stopColor="#ea580c" />
      </linearGradient>

      <linearGradient
        id="armor-gradient-critical"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#f87171" />
        <stop offset="100%" stopColor="#dc2626" />
      </linearGradient>

      <linearGradient
        id="armor-gradient-selected"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#60a5fa" />
        <stop offset="100%" stopColor="#2563eb" />
      </linearGradient>

      {/* Front armor gradient (amber) */}
      <linearGradient
        id="armor-gradient-front"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#fbbf24" />
        <stop offset="100%" stopColor="#d97706" />
      </linearGradient>

      {/* Rear armor gradient (sky blue) */}
      <linearGradient
        id="armor-gradient-rear"
        x1="0%"
        y1="0%"
        x2="0%"
        y2="100%"
      >
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="100%" stopColor="#0284c7" />
      </linearGradient>

      {/* Metallic effect */}
      <linearGradient id="armor-metallic" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.3" />
        <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.2" />
      </linearGradient>

      {/* Glow filter */}
      <filter id="armor-glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3" result="coloredBlur" />
        <feMerge>
          <feMergeNode in="coloredBlur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      {/* Strong glow for neon effect */}
      <filter
        id="armor-neon-glow"
        x="-100%"
        y="-100%"
        width="300%"
        height="300%"
      >
        <feGaussianBlur stdDeviation="4" result="blur1" />
        <feGaussianBlur stdDeviation="8" result="blur2" />
        <feMerge>
          <feMergeNode in="blur2" />
          <feMergeNode in="blur1" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      {/* Drop shadow for lift effect */}
      <filter
        id="armor-lift-shadow"
        x="-20%"
        y="-20%"
        width="140%"
        height="140%"
      >
        <feDropShadow
          dx="2"
          dy="4"
          stdDeviation="3"
          floodColor="#000000"
          floodOpacity="0.4"
        />
      </filter>

      {/* Inner shadow for depth */}
      <filter
        id="armor-inner-shadow"
        x="-10%"
        y="-10%"
        width="120%"
        height="120%"
      >
        <feOffset dx="1" dy="1" />
        <feGaussianBlur stdDeviation="2" result="offset-blur" />
        <feComposite
          operator="out"
          in="SourceGraphic"
          in2="offset-blur"
          result="inverse"
        />
        <feFlood floodColor="black" floodOpacity="0.3" result="color" />
        <feComposite operator="in" in="color" in2="inverse" result="shadow" />
        <feComposite operator="over" in="shadow" in2="SourceGraphic" />
      </filter>

      {/* Scanline pattern for HUD effect */}
      <pattern
        id="armor-scanlines"
        patternUnits="userSpaceOnUse"
        width="4"
        height="4"
      >
        <line
          x1="0"
          y1="0"
          x2="4"
          y2="0"
          stroke="rgba(0,0,0,0.1)"
          strokeWidth="1"
        />
      </pattern>

      {/* Grid pattern for technical look */}
      <pattern
        id="armor-grid"
        patternUnits="userSpaceOnUse"
        width="10"
        height="10"
      >
        <path
          d="M 10 0 L 0 0 0 10"
          fill="none"
          stroke="rgba(255,255,255,0.05)"
          strokeWidth="0.5"
        />
      </pattern>

      {/* Carbon fiber texture */}
      <pattern
        id="armor-carbon"
        patternUnits="userSpaceOnUse"
        width="4"
        height="4"
      >
        <rect width="4" height="4" fill="#1e293b" />
        <rect x="0" y="0" width="2" height="2" fill="#334155" />
        <rect x="2" y="2" width="2" height="2" fill="#334155" />
      </pattern>
    </defs>
  );
}

/**
 * Props for creating a tank-fill clip path
 */
export interface TankFillProps {
  id: string;
  fillPercent: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Create a clip path for tank-style bottom-up fill
 */
export function TankFillClipPath({
  id,
  fillPercent,
  x,
  y,
  width,
  height,
}: TankFillProps): React.ReactElement {
  const fillHeight = height * (fillPercent / 100);
  const fillY = y + height - fillHeight;

  return (
    <clipPath id={id}>
      <rect x={x} y={fillY} width={width} height={fillHeight} />
    </clipPath>
  );
}
