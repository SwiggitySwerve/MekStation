# Playing a Battle

## Start a Quick Game

Open **Quick Game** at `/gameplay/quick`. Setup has three steps.

1. **Select Units.** Add units from the list or choose [saved designs that can fight](designing-a-unit.md#check-battle-eligibility).
2. **Configure.** Choose the scenario type, difficulty, enemy skill and map, then generate the scenario.
3. **Review.** Check both forces and pick how to play.

Choose **Browse 3D Models** during unit selection to find stock designs with a detailed miniature. If a design has more than one appearance, choose **Battle miniature**. Tabletop and Orbit use the same local choice. It changes only how the unit looks. Its weapons and movement still come from the selected design. Other designs keep their usual pieces. If you run MekStation from source, the 3D model files are not part of the repository: run `npm run miniatures:fetch` once to download them. Without them, battles use the built-in drawn pieces.

**Interactive Skirmish** lets you command your units turn by turn. **Watch AI Battle** shows the computer playing both sides. **Auto-Resolve** skips to the result.

## Try a battle or watch a replay

Choose **Guided Battle** in Gameplay or Games to watch Switchback Pass at `/gameplay/demo`. Pick one, two or four units per side. Use **Play** to watch or the arrows to play one action. Select a log entry to replay it. Changing team size restarts the lesson.

On a phone, tap the stage to jump through the turn, the step count to open the log or a unit to inspect it. Settings lets you change speed, seek within one action, loop or pause after each step. The lesson uses scripted rolls and leaves your games and miniature choices alone.

Read the log left to right. The acting unit is on the left, the action icon stays in one column and the target is on the right. Silver crossed swords mark melee. **DFA** means Death From Above. The caption spells out the move below the names. Each unit’s loss appears at contact.

Each weapon gets its own line. **SL**, **ML** and **LL** are small, medium and large lasers. **MG** is a machine gun. A crosshair marks a declaration. When two lines share a step number, either plays the same declaration. Select the step for the full weapon names.

Open **Action Details** to see where the damage landed. **LT 7** means seven points of left torso armor. **RA** is the right arm, **LL** is the left leg and **IS** is internal structure. For a jump attack, the swords mark impact and the down arrow marks landing damage. A volley groups hits by unit. Step through individual shots to see the weapon, roll and damage.

From **Games**, choose **New Game (Demo)** to pilot an Atlas AS7-D against a Hunchback HBK-4G. Roll initiative to start. Reloading starts a fresh duel. The demo leaves your saved games and battle history alone.

**Watch demo replay** opens a completed duel between the same designs. It starts at deployment. Use the arrows to step through the recording or drag the timeline to a particular event. **Battle Log** lists the fight turn by turn. Choose any line to go to that moment. On a phone, the current event appears under the map, and **Replay details** holds the log, rules and history. The demo recording stays the same even if you play your own duel differently.

## The Battle Screen

Quick Game, solo campaign and hosted player seats use the same controls. The map fills the window. Click with a mouse or tap on a touchscreen.

- Choose the round and stage at the **top center** to see both forces, turn order and what to do next.
- Open **Battle menu** at the **upper right** for history, Help and actions such as leaving the battle. Hosted match and campaign details appear here when available. In a local desktop battle, **Show site navigation** brings back the site header without losing your draft.
- Use the **upper left** controls to zoom, reset the view or enter fullscreen when your browser supports it. A mouse wheel over the map zooms. Drag to pan and pinch to zoom on touchscreens.
- At the **bottom center**, the arrows beneath the tilted boards turn the board around the point you’re looking at. On Tabletop and isometric maps, each press turns the board by one hex side.
- Choose the Mech name at the **bottom left** to open the team roster. Choose an ally to focus the camera and choose the same ally again to return to the battlefield. Use the paired arrows or swipe the name to cycle through allies. The acting unit and its draft stay the same. Use the notebook icon to inspect the named unit. It stands beside the name, or in the team roster on phones.
- Use the **bottom right** to set up and commit your order or advance the stage. The stage can advance once every unit has acted, and one press or `Enter` does it. Passing an activation leaves the rest of your team free to act.

### Map Controls

The right edge has three map groups. Choose a group again or press `Esc` to fold it away. Your settings stay in effect.

- **Map** switches between Tabletop, top-down, isometric and Orbit views. It also holds the minimap and details controls. In Orbit, drag to turn the board, drag with the right button or two fingers to slide it, and use the wheel or pinch to zoom. Orbit shows the same marks and takes the same orders. Choose **Back to Tabletop** for the terrain layers and the minimap. A bright line marks the edge of the map in Tabletop and Orbit. The dimmed land beyond it is scenery: no unit can go there.
- **Terrain** shows extra movement cost, elevation and cover. Orbit does not have this group.
- **Targeting** shows firing arcs, line of sight, objectives and sensor coverage where available.

### Map Layers

Roads meet at hex edges and bridges cross the water. Look for pale banks at the waterline, lines of crops in fields and broken ground around rubble. Grass, sand, ice and snow keep their patterns as you turn the board. An amber zigzag is a trench: infantry and battle armor in it are harder to hit. An amber bank is a rampart: ground one level higher than behind it, which covers a 'Mech that stands behind it. A violet sign with an arch is the entrance of a tunnel: infantry and battle armor can go in there and come up at another entrance some rounds later. In Orbit, trees and buildings leave room around visible units. You can select a hex through the scenery.

The artwork follows the terrain in each hex. Use the terrain layers to check costs, elevation and cover before you commit a move. A patch of grass or a gap between trees has no separate effect on movement or line of sight.

You can combine layers without changing your order. On a wide map, use the pin to keep the layer icons visible.

| Icon           | What it shows                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| Diagonal arrow | Extra movement points for entering a hex. Ordinary ground stays blank.                                          |
| Peaks          | Height above or below your unit’s current hex. Level ground stays blank. Zoom in for numbers.                   |
| Hex outline    | Three lower edges mark partial cover. A complete outline marks full cover.                                      |
| Wedge          | Firing arcs. With sight on during movement, a cyan edge traces the front arc.                                   |
| Eye            | During movement, the area visible from your planned endpoint. During shooting, the line to the hex you inspect. |
| Flag           | Objectives and who controls them, when available.                                                               |
| Radio waves    | Sensor coverage, when available.                                                                                |

During movement, the key to the map and its movement costs is in **Map**. On a phone it is there in every phase. On a larger screen it stands on the map outside movement.

### Battle History

Choose the history icon in **Battle menu** to see the latest events with the search box ready. Typing finds matching entries throughout the history you can see. Matching words are highlighted, and an outline marks the current result. The surrounding entries stay in place so you can see what happened next. `Enter` steps to the next match, and `Shift+Enter` steps back. The arrow buttons beside the box do the same. Once the list has focus, `Page Up`, `Page Down`, `Home` and `End` move through it.

If you scroll away from the newest entry, choose **↑ Latest** in the heading to jump back to it. `Esc` clears the search first. A second `Esc` closes history and returns focus to **Battle menu**. In a hosted match or a solo campaign you can search only events visible to your seat.

### Shortcuts

Press `?` or choose **Help** in the Battle menu to see every shortcut.

- With the map focused, `WASD` or the arrow keys pan, `+` and `-` zoom and `Space` recenters the view.
- `Q` and `E` rotate the camera while the map has focus.
- `M` shows the minimap, `L` shows line of sight and `Shift+A` shows firing arcs.
- `Backspace` removes the last waypoint.

## In Portrait

The ally arrows sit side by side under the Mech name. Movement speeds open upward along the edge so you can still tap the map. Rotate the device to use a wider view without losing the route or volley you are planning.

## Turn Order

Each turn runs through initiative, movement, shooting, melee, heat and the end of the turn. When a unit can attack early, an **Early Melee** step comes between movement and shooting. A readout names the stage and what to do next.

Both sides roll initiative every turn. History shows the dice, any modifiers, who won and which side goes first. A tied total goes to the Player side. The winner chooses **Go first** or **Let the enemy go first**. That order applies to movement and to shooting declarations, and the sides alternate one unit at a time.

## Movement

Click or tap hexes to plot a route. Routes stay on the map until movement locks. You can normally pass through a friendly unit’s hex. A move may finish in another unit’s hex: up to two units of one side and four in all, but never two ’Mechs. A unit that enters an enemy’s hex has to stop there, unless it is a ’Mech crossing infantry. The map then shows the units side by side with their number. Click or tap the one you mean, or open the orders menu (right click, long press or Shift+F10) and choose it there. With the keyboard, Enter steps through the units of the hex. A grounded DropShip occupies its own hex and the six around it.

The two shaded areas show where you can walk or run. The dark lines show where moving farther from your starting hex increases your defense. A winding route can cross more hexes than the straight-line distance suggests. Check **Defense** for the actual route, including any jump bonus.

A running turn on pavement can require a piloting roll, even if you only change your final facing there. Review the warning before you lock in the order.

Before you plot anything, **Hold Position** keeps the unit where it is with no movement heat. A unit that cannot move has **Pass** there instead. A WiGE in the air has both: **Hold Position** lands it and **Pass** keeps it up. On a wide screen the checked hex under the pad is **Hold Position**. On a phone or tablet, open the speed button at the bottom right to find it. A route, facing change or posture gives you a draft to review before you commit.

On a wide screen the speeds appear at the bottom right as soon as you plan something. On a phone or tablet, tap the speed button at the bottom right to open them. One chevron means Walk, two mean Run and two pointing up mean Jump. The number is the movement you have at that speed. Choose a speed to see MP spent and available, heat, defense and the modifier to your own shots. A triangle opens the piloting checks.

The pad at the bottom right steers the unit. Up steps one hex forward, down steps one hex backward and the curved arrows turn. A step back keeps the unit facing its enemy, and it can only walk that turn. A dimmed arrow means there is no room or no movement left that way. Tap the middle of the pad to fold it and again to open it. On a phone the pad makes room while you pick a speed. With the keyboard, focus the pad and use the arrow keys.

**Undo last step** is in the bottom row, left of the checkmark. It takes back the last hex, turn in place or posture. It appears only while something is planned. The gold checkmark locks in the movement order. You can review and edit the route until then.

**To run, turn, run again and aim**, tap the first waypoint. Choose Run, on a phone or tablet behind the speed button. Use the curved arrows on the pad to turn, then tap the next hex to extend the route. Turn again at the endpoint to set the firing angle. Check that Run still fits and tap the checkmark once. All legs and turns spend one movement budget. Tap the last waypoint to remove a leg.

**To check sight before shooting**, tap the crosshair, then the eye. Yellow marks clear sight, dotted yellow marks partial sight and uncolored terrain is blocked. The area starts at your unit and follows the last waypoint. Turning in place changes the firing arc, so turn on the wedge to see which visible hexes are ahead. A visible target can still be outside your weapon’s arc or range. The shooting phase checks the shot.

Postures such as standing up, going prone, **Hull Down** and **Evade** stand with the speeds. On a wide screen they are always in view during the move. On a phone or tablet they open with the speed button. Each is a picture and appears only where it is legal. Point at one, or use a screen reader, for its name and price. **Evade** (`V`) makes the unit harder to hit and builds more heat than running. An evading unit cannot shoot or make a melee attack that turn. If it gets a melee activation, choose **Pass**.

Other orders for the unit, such as **Shut Down**, stand above its name at the bottom left in every phase. On a phone they are under **Unit actions** in the Battle menu. The trash can is **Dump Ammunition**: while a unit moves, shoots or fights hand to hand, it opens one button for each ammunition bin. An order that needs a second answer asks for it in the same place.

## Early Melee

Some attacks happen after movement and before shooting. A unit that ran forward can charge. A unit that jumped without mechanical jump boosters can make a Death From Above attack. A pilot with the Street Fighter ability can also attack early. In each case, you need an adjacent enemy. An early attack uses that unit's melee for the turn.

Charge and Death From Above are available only in this step. If you pass, the unit gives up its charge or Death From Above for this turn. It keeps only ordinary melee, such as a punch or kick, for the Melee step.

## Shooting

1. Choose left, straight ahead or right on the three torso hexes, then press the lock. The direction stays relative to the legs as the camera turns. **Edit facing** brings the choice back until you fire. A changed direction clears the shots, and asks first.
2. The wheel on the right lists the enemies you can hit from there: the name, the distance in hexes and how many weapons reach. Tap one in the list or on the map.
3. The wheel turns over to your weapons, with that enemy at the top. Every free weapon that reaches it is already switched on. Each row is one type of weapon: **−** takes one away, **+** adds one, and between them you see how many of those in reach are aimed here and their chance to hit. If the weapons of a type differ, **−** takes the worst chance first and **+** the best. A type that cannot hit stands last, with the reason in its tooltip.
4. To split fire, tap the enemy at the top. The list comes back and your orders stay. Choose a second enemy and tap **+** to move weapons to it. The chances include the penalty for a second target. **Undo** takes back the last step. Tap a weapon to read its roll, range, modifiers and expected damage; on a phone they are behind the **i**. There you also choose the firing mode, an aimed shot and other settings. **Help** explains the symbols.
5. Check the projected heat and press the check mark to **Fire**. It shows how many weapons fire. With no shots assigned, the crossed-out gun is **Hold Fire** for this unit. Sides alternate declarations. All declared shots resolve together when shooting locks.

After shooting locks, choose the shot count to open **Shooting Results**. It shows the roll and the details visible to you, including the weapon, target, damage, hit location and any unit destroyed. Use **Previous** and **Next** to step through the volley. If shooting ends a local battle, the results screen keeps the final volley. In a hosted match, the round button shows the outcome and the shot count stays on the board until the room closes.

## Melee

Adjacent units that survived shooting can fight if they did not attack in early melee. Charge and Death From Above are not offered here. In a local battle, choose the attack name in **Orders** to see the roll, damage and risks to your unit. Press `Esc` to close the preview. **Declare** sends the attack directly. If the attack needs a grip choice, pick it in the row before declaring.

## Multiplayer

**Multiplayer** at `/multiplayer` creates or joins a match with a room code. Hosted matches and co-op campaigns are previews and may stop or lose results. Peer-to-peer lobbies cannot connect at present. A friend on another computer at home can join one battle: in the lobby the host chooses **Let a Friend Join** and reads out the address and the code. **Turn Off** ends it. See [GM Two-Player Campaign](./gm-two-player-campaign.md) for details.

### A Hosted Match

The lobby keeps the usual page until the match starts. Then the map fills the whole window on a desktop or a phone.

- Choose **Match details** from **Battle menu** for room and match information. The menu also holds the available session actions.
- Use the same movement, facing and weapon controls as in Quick Game. You can hold position, pass, or assign individual weapons to eligible targets and send one volley.
- When you spectate, the same map fills the window. You can move the camera, switch layers, read and search history and review the volley. **Spectating** replaces the order controls. Leave through **Battle menu** and **Back to multiplayer hub**. During a pause the link appears on the pause notice.

If automatic retries stop after a disconnection, choose **Reconnect** when the server is back. This reloads the latest match state for your seat. Check the current turn before entering another order. If your session has expired, unlock the vault again.

The server decides every result. Your history contains only the events the server has shared with you. A pause closes the menu and history. After play resumes, reopen them from **Battle menu**. Hosted battles use standard pieces for players and spectators.
