# attack-effects-system Specification

## Purpose

Defines attack visual effects: per-category primitives, weapon colors, impact flash and miss rendering, multi-shot staggering, reduced-motion fallback and click-through.

## Requirements

### Requirement: Per-Category Effect Primitive

Each weapon category SHALL render one primitive: laser beam (400ms), missile dashed trail with arrowhead (600ms), ballistic tracer dashes (300ms) or physical shockwave ring at the target hex (400ms).

#### Scenario: Laser renders as colored beam

- **WHEN** a medium laser attack plays
- **THEN** a solid green beam SHALL render origin to target for 400ms

#### Scenario: Missile renders as dashed trail with arrowhead

- **WHEN** an LRM-10 attack plays
- **THEN** a dashed line with arrowhead SHALL animate origin to target for 600ms

#### Scenario: Ballistic renders as tracer dashes

- **WHEN** an AC/10 attack plays
- **THEN** short bright tracer dashes SHALL move along the line for 300ms

#### Scenario: Physical renders as shockwave

- **WHEN** a kick plays
- **THEN** an expanding ring SHALL render at the target hex for 400ms

### Requirement: Weapon Color Mapping

Each weapon type SHALL map to a fixed color: ER variants red-orange, pulse lasers an IR tint, standard medium/large lasers green.

#### Scenario: ER variants use red-orange

- **WHEN** an ER large laser beam renders
- **THEN** it SHALL be red-orange

#### Scenario: Pulse lasers use IR tint

- **WHEN** a medium pulse laser beam renders
- **THEN** it SHALL be the IR-tinted variant

#### Scenario: Standard medium/large lasers use green

- **WHEN** a standard large laser beam renders
- **THEN** it SHALL be green

### Requirement: Impact Flash

A hit SHALL render a 150ms white flash at the target hex after the primary effect. A miss SHALL render no flash, draw the primitive at 40% opacity, and overshoot the target by one hex in the attack direction.

#### Scenario: Hit triggers impact flash

- **WHEN** a hit's primary effect completes
- **THEN** a 150ms white flash SHALL render at the target hex

#### Scenario: Miss suppresses impact flash

- **WHEN** a miss plays
- **THEN** no flash SHALL render, the primitive SHALL be at 40% opacity and overshoot one hex

### Requirement: Cluster and Multi-Shot Staggering

Multi-projectile weapons SHALL stagger primitives to read as a salvo.

#### Scenario: LRM salvo staggers trails

- **WHEN** an LRM-20 volley renders
- **THEN** 20 trails SHALL fire 30ms apart, total ≤ 1200ms

#### Scenario: Ultra AC double-tap staggers tracers

- **WHEN** an Ultra AC/10 fires both shots
- **THEN** two tracers SHALL fire 80ms apart

#### Scenario: Rotary AC burst staggers five tracers

- **WHEN** a Rotary AC/5 fires at full rate
- **THEN** five tracers SHALL fire 40ms apart

### Requirement: Reduced Motion Fallback

With `prefers-reduced-motion: reduce`, every attack SHALL render as a single 300ms fading origin-to-target line with an 80ms, 50%-opacity flash, and no arcs, shockwaves or staggered trails.

#### Scenario: Reduced motion collapses effect

- **WHEN** an attack resolves under reduced motion
- **THEN** a 300ms fading line SHALL render, the flash SHALL be 80ms at 50%, and no arcs, shockwaves or staggers SHALL render

### Requirement: Click-Through Preserved

The effects layer SHALL NOT intercept pointer events (`pointer-events: none`).

#### Scenario: Effects do not block clicks

- **WHEN** the user clicks a unit under an active beam
- **THEN** the click SHALL register on the token
