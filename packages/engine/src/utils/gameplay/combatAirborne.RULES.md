# Native target airborne fact

`deriveTargetIsAirborne` owns the target fact used by weapon-attack hydration.
It replaces the independently supplied `IUnitGameState.isAirborne`; a stale
true/false flag cannot override native state. Without an established combat
envelope/elevation mapping it returns `undefined`, not a guessed flight fact.
For represented attackers the same predicate uses their own terrain.
An attacker without a combat envelope retains its legacy airborne flag.
Physical and movement eligibility use their own rules.

Pinned MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

- `Entity.java:15944-15948` is
  `(!destroyed && altitude > 0) || mode == AERODYNE || mode == SPHEROID`.
  Preserve that precedence: destruction gates altitude only.
- `IAero.java:945-962` restores AERODYNE/SPHEROID on liftOff, including
  liftOff(0); `IAero.java:964-979` sets WHEELED and altitude/elevation0 on land.
  The transported aerospace lifecycle maps grounded to landed/WHEELED and
  airborne/taking-off/landing to flight mode. No additional native mode transition was identified for
  those local labels. Both construction designations satisfy the same flight
  mode disjunction, so this boolean query tests their union; it neither guesses
  the designation nor stores a new mode. A destroyed flight-mode aerospace
  unit still satisfies the independent mode branch, as native does.
- `Entity.java:14126-14148` rejects destroyed VTOL/WiGE, requires that motion
  mode, rejects building/bridge level >= elevation, otherwise uses elevation>0.
  The existing vehicle altitude controls represent that relative elevation;
  map base elevation and unit height are not substitutes. Unspecified vehicle
  altitude stays unknown.
- A battle armor squad or platoon that may land records altitude 1 or 0 from
  its opening (`movement/squadFlight.ts`) and is judged the same way. A battle
  recorded before that has no altitude, and its squads stay unknown. Other
  combat-envelope families are not established.

Session hydration, projection, runner and live ranged estimation use terrain
at each participant's own position. Recorded boards use the initial features
and then apply terrain changes in order. A roof at the attacker's location
can change Shaky Stick eligibility. Woods at the target's location can
activate Forest Ranger. Terrain along the line is evaluated separately.

The target hydration helper accepts a separate airborne context for callers
that have one. It defaults to the same terrain input used for target abilities.
See `toHit/stateHydration.ts`, `combatProjection.toHit.ts` and
`gameSessionCore.attackToHit.ts`.

Physical `isAirborneVTOLOrWiGEForPhysicalAttack` and movement
`isAirborneAeroState` answer different eligibility questions with different
destruction and supported-mode contracts. They are not copies of this full
native target predicate and are not replaced by it. The physical check shares
only the roof and bridge rule, `isOnOrInStructure`.
No complete native airborne/gameplay parity is claimed for other families.

## Ground-map ranged modifiers

The [movement calculator](toHit/movementModifiers.ts) excludes aerospace
targets from the ground movement table even after landing. A hovering VTOL
can earn the flight point at zero distance. WiGE needs a flight move.
Jumping and flight add at most one point together. See the pin above,
`Compute.java:3011–3013,3037–3060,3099–3145`, `Aero.java:2900–2902` and
`MoveStep.java:2467–2476,2521–2530`.

The [target calculation](toHit/calculate.ts) subtracts one for a Small Craft
with a represented aerospace state and a confirmed landing. Missing flight
state, landing in progress, a fighter and a DropShip all leave that modifier
absent. See `ComputeTargetToHitMods.java:313–319`, `SmallCraft.java:157–160`
and `Dropship.java:149–152`. Space combat is outside this calculation.
The occupied sight and minimum range checks both use the flight lifecycle.
Altitude tiers for attacks from the ground are a local rule in
[ground-to-air fire](aerospace/groundToAir.ts): altitude 1-3 adds 1, 4-6 adds 2
and 7-10 adds 3. Indirect fire cannot engage an airborne target.

The [crew injury calculation](toHit/damageModifiers.ts) uses the actual
pilot hits for ordinary aerospace units and a single point for an injured
tank commander or VTOL copilot. The optional capital fighter rule requires
information outside the current battle state. See
`ComputeAttackerToHitMods.java:425–441`, `Tank.java:619–624` and
`Entity.java:14290–14309`.
