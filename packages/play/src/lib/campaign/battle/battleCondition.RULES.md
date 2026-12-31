# Damage between battles

A campaign unit fights with the damage it has. Two functions own that, and no launch or settlement works it out for itself:

- [battleCondition](battleCondition.ts) turns the campaign record into the unit that starts a battle. The result is stored in the battle's opening (`campaignCondition`), so a replay needs no campaign.
- [applyUnitDelta](../processors/postBattleProcessor.helpers.ts) turns a finished battle into the campaign record. It takes off only what this battle cost, measured from the recorded opening. An unhurt unit keeps its earlier damage, and a repair made while the battle ran is kept.

## What is carried

- Armor, structure and ammunition for each location and bin, lost locations, critical hits on systems and mounted items, and pilot wounds.
- Heat only in Solo, where the campaign clock cools machines. Elsewhere machines start cool.
- A unit without a record starts whole.
- A record older than `IDestroyedComponent.hits` names a damaged part without its slot. Its repair ticket stays, but no battle can place that damage.
- A vehicle's motive damage and wounded crew positions, and an aircraft's engine, avionics and control surface hits. They are kept as damaged parts like any other. The thrust lost to a failed control roll, lost fuel and a stunned crew end with the battle.
- A platoon's structure is its living troopers, and each trooper of a battle armor squad is a location with one point of structure and the armor of the suit. The dead stay out of the next battle until they are replaced; the unit keeps its full strength on record, and a platoon's firepower and a squad's attacks follow the living.
- Opponents are made for one mission and have no record.

## Bombs

A company's aircraft bomb [out of its stores](bombStores.ts), as in MekHQ. MegaMek's prices (`BombType.java`) are 5,000 C-bills for an HE bomb, 6,000 inferno, 8,000 cluster, 10,000 laser-guided, 12,000 Thunder, 18,000 small and 35,000 large fuel-air. A rocket pod costs 15,000, a TAG pod 50,000, an air-to-air Arrow 9,000 and a light air-to-air missile 6,000.

- The opening tells each aircraft that can carry bombs what the stores hold (`campaignCondition.bombs`). The side shares that: what one aircraft takes aboard, the others no longer find.
- A settled battle takes out what was dropped and what was aboard an aircraft that was destroyed or whose pilot ejected. Bombs still aboard any other aircraft go back.
- The bombs of a battle that waits for its settlement are not there for the next one. Stores never go below none, so bombs sold while the battle ran are not owed.
- The computer takes them aboard too when it plays the company's side.
- An opening without `bombs` has none: the stores were empty, or the battle is from before they were counted.

## A battle that waited to start

Before saving a new solo launch, check every [readiness requirement](../readiness/selectUnitReadiness.ts), including the pilot assignment. A co-op launch belongs to the same role and match throughout preparation. For an older local room without a match ID, compare the room code.

A saved battle can wait for days. Before starting it or forecasting its outcome, [check the roster again](../../../../../../src/stores/campaign/requireUnitsAsSent.ts) after loading the designs. Opening the linked campaign once is allowed. Changing campaigns while the designs load cancels preparation even when both rosters have the same IDs. If a unit left, its design or pilot changed, or it can no longer deploy, the player must launch again. An empty seat in a saved battle may stay empty. Once the battle starts, retrying its delivery must finish that battle.

## Battles from before this was recorded

An opening without `campaignCondition` keeps its meaning: the unit started whole. Its loss is measured from the construction maxima, so a battle that was still waiting when the app was updated adds its damage to the record.

## Waiting results

A finished battle waits in a queue until its review, the day advance or the next launch applies it. An encounter launch and its forecast [apply the queue](../../../../../../src/stores/campaign/settleQueuedBattles.ts) first; otherwise the unit would start from before that battle. After each result, check that the same campaign visit is still open before reading a refusal or applying the next result. A reopened campaign owns its own queue. The campaign host's browser [records a finished co-op mission](../../../../../../src/stores/campaign/coopMissionOutcomes.ts), because only that browser holds and saves the campaign.

Fast-forward applies results at the day advance, except before a team's second battle on the same day: it applies the queue first, so that battle starts from the condition the first one left. A unit or pilot the [launch check](../readiness/selectUnitReadiness.ts) blocks stays home and the rest go. If nobody can deploy, the battle is not fought, the contract stays open and the day report says so.
