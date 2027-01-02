# What a side is told in a battle with hidden information

Decided by Wes on 24 December 2026 (`docs/OWNER-DECISIONS.md`). The code in
this folder is the only place that decides what leaves the server.

## How it works

The server folds the record of the battle once per audience: each side, and
the watchers. For each recorded event the fold gives at most one frame: the
changes of that audience's view, and the events it is shown. If neither
changed there is no frame, so an audience cannot count what it is not told.
A device applies the changes. It never folds the events of a fogged battle.
Live play, a reconnect and a restart run the same fold over the same record,
and judge sight by the board as it was at each event.

Everything is an allow-list. A new field of a unit, of the state or of an
event does not compile until somebody decides who may know it, and unknown
data is left out at run time. The last step drops every value and key that is
the id of a unit the audience has never had a contact for.
A list of which the audience may see nothing is left out: an empty one would
tell that the other side has entries.

## Rules

- The members of a side share what any of them sees, a unit the computer plays
  for them included. Sight is the sight of the battle rules
  (`utils/gameplay/visibility.ts`). Wrecks and units that left the map see
  nothing. Exits recorded one right after another happen at once: whoever saw a
  unit before the first of them is told that it left.
- Only new hidden battles carry `flightSight` in their opening. Older battles keep
  measuring range to the current hex and choosing fire at the point of passage.
  With this flag a unit on the ground sees an aircraft in flight whose path came near enough
  this turn, if the line to where it is now is clear (MegaMek 48fcb2f64,
  `Compute.java:4523-4528`, `LosEffects.java:524-526`).
- The computer plays each unit on what its side sees now
  (`viewerKnownSessionUnits`), on either side. It chooses its targets by the
  places the units really have, not by where an aircraft is shown for a shot,
  and the battle checks each order the same way.
- An enemy unit is first a **contact**: a place, a facing, how it moved and
  stands. It is **identified** (design, size, rough condition in quarters) and
  then known **exactly** (the record sheet), one step at each change of phase
  that begins and ends with the unit in sight. A step once reached is kept. The
  host may set `fogDetail`, the last step a match allows.
- The log of a side has a row for each step it reached by sight. The record has
  no such event, so after the battle the rows are told again from it. A step the
  game master tells is none of these, also of a unit in sight.
- A unit out of sight keeps the mark where it was last seen, as it was then.
  When that hex comes into sight and the unit is not there, the mark goes.
- Who sees a carrier sees who rides in it, as far as the carrier is known; how
  much room each takes is for `exact`. Boarding or getting off out of sight
  changes nothing: the old mark stays, and none appears.
- Nothing that happens to a unit out of sight is told: not its moves, its
  damage, nor its destruction. A wreck is learned of by seeing it.
- An aircraft in sight shows its speed, its altitude and its turns. Its thrust,
  fuel and bombs are on the record sheet. Of the hexes it flew over a side is
  told those that were in its sight right after the flight, also when it knows
  the aircraft exactly. Fire from the ground is reckoned, declared and resolved
  from the closest of these (`flightsTold.ts`), the computer's too. While it is
  off the map it sees nothing and is out of sight.
- An own unit that is hit by an unseen one is told of its own damage, not of
  the attacker. The same goes for an own unit that an unseen searchlight lights
  up: its owner is told that it is lit, not by whom or from where.
- Orders and plans are the owner's alone until the battle rules reveal them.
  A sealed order of the other side gives no frame until then. The host's
  logs omit orders, receipts, sealed picks and refusals, even anonymous
  warnings that could reveal the timing or number of attempts. This includes
  equipment warnings when a unit is picked, launched or restored. Only the
  sender hears why a pick failed. Only the host keeps the running record,
  even when a guest has MekStation installed.
- A custom objective has two sides. A host who plays proposes a win or a
  draw. One present player on the other side can agree or decline. Only a
  game master without a side may rule alone. A proposal leaves the record
  closed until the battle ends. A computer cannot agree, so with hidden
  information the lobby needs either a player on each side or a game
  master. In a hidden co-op mission with a custom objective the host must
  stay in Command HQ. A host already playing against the computer in a
  saved battle or mission can still rule on its objective. Concede is a
  separate order.
- Agree, Decline and Withdraw apply only to the proposal the player saw.
  Agree counts how often that side proposed that result. Decline and
  Withdraw name no result, so they count every public proposal. Older guests
  can still answer with a current viewer head. Without either reference,
  only the first matching proposal is unambiguous.
- Only teammates see a proposal to concede or its number. A decline or
  withdrawal advances that side's number even across restarts. The first
  proposal accepts older replies without a number. A replacement requires
  its own number because a private vote does not advance the battle history.
  A receipt for an earlier vote acknowledges only that same decision.
- Artillery that lands on a later turn is ordered in secret, and the turn it
  lands is not told. Where the shell comes down is told to everyone, without
  who fired it unless that unit is in sight.
- A unit that goes into a tunnel: who sees the entrance is told the unit, the
  tunnel and the entrance. Where and when it comes up is an order of its side
  (`TunnelExitChosen`) and stays one until the battle is over, also that it
  waits at an exit that is full or has fallen. Who did not see it go in keeps
  the old mark, and only who sees the hex learns that it came up. A game master
  without a side reads the order, as with the hex a reinforcement arrives in;
  watchers do not.
- Work on demolition charges is a secret of its side. Where they go off is told
  to everyone, without who set them off unless that unit is in sight.
- Watchers are told what every side but the unit's own found out, and a place
  only if all of them hold the same one.
- In a battle of several sides each side sees for itself. A player holds one
  side, or they would see for two. A side that is out keeps its own view until
  the battle ends.
- There a unit's marks (TAG, Narc, iNarc) are known with the unit, but not which
  other side set them. Whoever sees the shooter is told as it happens.
- Of the initiative everybody reads each side's last roll. Modifiers, and the
  ties that give them away, are for the side itself. Show an unmodified
  score as the roll alone, whether or not the other side has a bonus.
- Dice (`rolls`) are told to nobody: the first event of a command carries the
  dice of all its events. The results are told with each event.
- The game master has the full record. They may tell the other side, or one of
  several, where a unit is and how much they know of it, also past `fogDetail`. That is an
  event of the battle (`UnitRevealed`): the side that is told sees it at
  once, the owner and the watchers after the battle. What is told is kept like
  what was found, and a unit out of sight is marked as one last seen there.
- A game master without a side may correct the battle, one who plays may not.
  A correction of a unit is told to its owner and to whoever sees the unit
  where the correction leaves it, with the new value only if they know that
  much of the unit. A unit put out of sight is not said to have gone anywhere;
  a rescue is seen by whoever saw the unit. Initiative and objectives are told
  to everyone, as ever.
- A game master without a side may take the battle back, one who plays may not:
  the points to go back to and the preview name what the sides hide from each
  other. Each side then has the view it had at that point, folded from the
  record that is left, so marks, sheets and reveals from later are gone. The
  players still remember them. Before confirming, the game master alone is
  told what each side has learned since (`rewindKnowledge.ts`), also of orders
  that still stand. Everybody is told that the battle went back, and to which
  turn and phase, and nothing else.
- Who plays for a player who is away is told to everyone. The other sides get
  one notice for each player. It names no unit and does not say how many there
  are.
- A pause never reveals whether a player or a whole side has units left.
  Without a connection they hold up the battle like anybody else, and somebody
  has to play for them until they are back.
- A side that talks about giving up does so alone. The others read it once the
  battle is over.
- After the battle everything is shown to everyone.

## What stays visible

The turn order is common knowledge, so every side sees that another one
took a turn, also when the unit that acted is not in sight. From this a
player can count the units that still act. Who holds an objective is common
knowledge too, also when the unit that holds it is not in sight.
