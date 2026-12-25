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
      {/* Selected location */}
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
