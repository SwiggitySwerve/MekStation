# Local market offer lifecycle

`offerLifecycle.ts` owns local admission, eligibility, identity and recovery.
The day processors own generation cadence. `FinanceService.recordTransaction`
owns finance arithmetic. Store actions own local commit and enrollment rollback.
No rendering code decides eligibility or computes purchase/hire costs.

`personnelMarket.ts` owns initial personnel-market generation and generated
offer identity. The shared store create action initializes enabled local and
host markets before publishing state or saving. The initializer and daily
processor use the same campaign-seeded personnel stream. IDs derive from
campaign identity, resolved seed, UTC date and ordinal without extra attribute
rolls. VTOL, conventional aircraft and vessel pilots are each rolled from a
stream of their own, as often beside ground crews as MekHQ's tables have them,
so the other offers do not move. Stored identities and explicit empty pools are never regenerated.
Disabled markets retain their absence so enabling a local market later can
still initialize it on first open.

- Local hire, accept and legacy first-open seeding refuse any `coopSession`
  and an active day-advance lock. Unit trade (`unitTradeRefusal`) and decline
  refuse a co-op guest only and the same lock.
- A declined contract stays declined until replaced by a new market cycle.
  Accepted mission evidence wins over stale offer/decline records on reload.
  Accepting consumes the offer and its decline marker.
- Personnel/unit explicit expiration dates are inclusive. Contracts have mission
  dates rather than a separate offer deadline: monthly refresh replaces the
  pool, except a follow-up made since the last one (`followUpsToKeep`); a contract whose end date is past cannot be accepted.
- A hire checks funds, records payment and consumes the offer before adding the
  pilot. A synchronous enrollment failure restores campaign and roster state.
  Reentrant/repeated attempts see the consumed offer. Finance loan fields survive.
- A unit offer names a design; the bought unit's roster id is `bought-<offer id>`,
  so two offers of one design are two units.
- A unit purchase returns finances, force enrollment and consumed market together.
  It records a transaction through the existing finance service. Missing root
  force, existing enrollment, stale offers and insufficient funds cannot charge.
- Recovery only prunes. Existing mission membership, force enrollment and stable
  payment IDs prove consumption; a matching bound personnel roster additionally
  blocks hiring. Personnel roster state is separately persisted, so loaders do
  not infer it from another campaign's currently mounted roster. They use the
  same persisted force/payment evidence. Recovery never creates a transaction,
  changes money or fabricates enrollment. It is idempotent.
- Local loaders do not rewrite the market state of a co-op source record.

## Pinned MekHQ parity

Read with `git show e7adc2c:<path>` in a MekHQ clone (paths below are relative
to `MekHQ/src/mekhq/`):

- `campaign/mission/contract/utilities/ContractAcceptance.java:98-105` removes
  the market offer before setting ACTIVE and registering its mission.
- `gui/dialog/markets/contractMarket/ChaosContractMarketDialog.java:687-694`
  deletes a declined/deleted offer from both market and dialog; there is no
  independent declined-state flag. MekStation retains its existing hidden-offer
  representation and enforces equivalent ineligibility.
- `gui/dialog/markets/personnelMarket/PersonnelMarketDialog.java:547-566`
  debits the market cost before `recruitPrepaidPerson`, then removes applicants.
- `gui/panes/UnitMarketPane.java:490-576` checks funds, debits UNIT_PURCHASE,
  acquires units and removes their offers.
- `gui/dialog/DataLoadingDialog.java:454-455` refreshes personnel applicants
  at campaign start; `campaign/ForceHumanResources.java:1044-1048` bypasses
  the normal date restriction. `campaign/campaignOptions/CampaignOption.java:995-996`
  defaults the personnel market to disabled. MekStation differs on purpose:
  `applyPreset` opens it for every new campaign except Solo, which has no hiring
  screen. A save without the setting still reads as disabled.

## Prices and what may be traded

- An offer of a campaign with unit price settings is multiplied by the one for
  its design's technology and group when the offer is made
  (UnitMarketOffer.java:140-165), inside `baseCost`, so a standing offer keeps
  its price and `unitOfferPrice` is both what is shown and what is charged. A
  save without the settings offers at the design's price.
- A group that may not be bought (`groupMayBuy`) is never offered, and buying a
  standing offer of it is refused by name.
- The Units On Offer setting is added to each market's die roll for how many
  units it has (AtBMonthlyUnitMarket.java:113, 387-396).
- With Sell Units or Sell Parts off, the sale is refused.
- A unit nobody can repair (`isBeyondRepair`) sells at the unrepairable price in
  place of the damaged one (Part.java:361-365).

## Which designs a month offers

`unitMarket.ts` `designDraw` follows MekHQ `AbstractUnitMarket.java`. A drawn
design is not offered when the campaign may not buy its group, which includes
the Clan equipment limit (200-207), with automatic acquisitions too: unlike a
part order, the market has no such exemption there. An older save's unchosen
limit reads as allowed (`withPartLimits`). Nor is a Clan design offered to a company that is not Clan
before the Battle of Tukayyid, 21 May 3052 (227-230, `MHQConstants.java:600`).
The other offers keep their dice. The technology level does not limit the
market. Offers already made stay.

## Aircraft and civilian vehicles

A seller's aerospace fighters are as common as its 'Mechs and cost by the same
modifier (AtBMonthlyUnitMarket.java:119-343). No faction table names aircraft,
so they come from the general list of the company's technology: the Inner Sphere
fighters for others, the Clan OmniFighters for a Clan company. The civilian
market sells wheeled, tracked and hover support vehicles to every company: very
many (ubiquitous), price modifier +2, quality F (115-117,
UnitMarketType.java:181). No Clan civilian vehicle is listed, so a Clan company
is offered none.

Conventional fighters have a rarity of their own at each seller (130, 181, 203,
239, 337). Small craft are on the open market alone: rare, price modifier +2
(139). Neither is named by a faction table, and no Clan conventional fighter is
listed. A campaign seats one named person in a small craft, its pilot, where
MekHQ also asks for gunners and crew.

All of them roll from dice of their own, keyed by the day, and follow the
'Mechs and vehicles, the last two after every other offer, so they change no
offer that was there before them.

DropShips and JumpShips are not listed, though MekHQ offers them.
MekHQ offers no ProtoMeks, WarShips or space stations.

## Infantry and battle armor

A seller's battle armor is as common as its 'Mechs, and every seller's infantry
is ubiquitous, each at the seller's price modifier
(AtBMonthlyUnitMarket.java:119-343). No faction table names troops, so they come
from the general list of the company's technology, each from its introduction
year. An offer is one whole platoon or squad. A soldier or a battle armor
trooper from the personnel market crews it. Both roll from dice of their own,
keyed by the day, and follow every other offer.

## The black market

It sells to every company that is not Clan, after every other market has rolled
its 'Mechs and vehicles, so it changes none of those offers (AtBMonthlyUnitMarket.java:317-344):
'Mechs and fighters very rare, vehicles rare, price modifier -8, quality A on one or two of a
d6 and F otherwise (UnitMarketType.java:180). It draws from the general list, not
from a faction of the current system.

On a purchase the seller cheats on one or two of a d6: the price divided by that
die is lost and no unit arrives (UnitMarketPane.java:501-518). `purchaseUnit`
rolls the die from the campaign seed and the offer id, so a retry or a reload
cannot change it and no offer stores it. The buyer needs the whole price, the
offer is consumed either way, and the page states the risk before the purchase.

## Factories

`factoryRolls` in `unitMarketSellers.ts` owns who a factory sells to. Its units
are of quality F (UnitMarketType.java:181).

- A company that is not Clan needs a unit rating of B: people who are Regular on
  average (`unitRating`; Campaign.java:5345). One random holder of the system it
  is in sells, if that is no Clan (AtBMonthlyUnitMarket.java:244-279). Price
  modifier +2.
- A Clan company buys in a system its own Clan holds, whatever its rating
  (286-314). Price modifier -4. A Clan campaign that does not name its Clan has
  no factory. No Clan small craft is listed, so the factory offers none.

The factory rolls after every other offer, from dice of its own keyed by the
day, so it changes no other offer. It appears with the next monthly refresh; the
offers of a save stay as they are.

## Selling a unit

`unitSale.ts` owns the price and what leaves the campaign with the unit;
`src/stores/campaign/unitMarketActions.ts` values the design the server stores
for it and commits roster, force and money in one save. The price is asked for
first and checked again at the sale. `calculateUnitCost` owns the new price;
a design it cannot price cannot be sold.

## Recruits

`hiredRecruit.ts` owns the roster entry of a recruit, for a local hire and for
the server's. The entry keeps the offer's name and skills as its statblock until
the pilot records are updated; a battle then reads the record. A mission sends
nobody out while that update fails.

## Co-op authority

Every authority derives a hire or an acceptance from the market it holds, via
`authoritativeOffers.ts`: a `HireOffer` names only the offer id, and an
`AcceptContract` only names the contract. `HirePilot` is refused everywhere.
The durable commands read the source row in their own transaction; the server
co-op host reads the saved row at each intent; the in-browser host reads its
live campaign. Declined, ended, consumed and unaffordable offers are refused.

- The co-op host's Hire and Accept send `HireOffer` / `AcceptContract` to
  the campaign host and write nothing locally. The ledger projection and the
  record rewrite both drop offers the ledger has consumed.
- The co-op host buys and sells units with its own whole-record save
  (`commitRosterEnrollment` / `commitRosterChange`), as it pays a ransom. The
  campaign server takes that save from the live host's bearer only, commits it
  with a journal snapshot and publishes the balance, roster units and forces to
  the guests. A refused save is rolled back. A second trade from a stale tab, or
  a retry after a lost answer, meets the version check and charges nothing.
- The server refuses a host save that takes a unit fighting in an active battle
  of the session off the roster (`UNIT_IN_BATTLE`): the host's browser does not
  mark those units. Refit and a waiting battle result refuse as in solo.
- A guest reads the offers and the units from the saved record, re-read when
  the host's state changes, on every campaign page (`useGuestRecordRefresh`), so
  the GM's repair, salvage and parts corrections arrive too. Hire, Accept, Buy and
  Sell are disabled with the reason, and the server takes no guest save.
- The co-op host's Decline of a contract is a save of its own, made at once so
  that the campaign host refuses the offer from then on (`offer-declined`).
  Negotiated terms are saved the same way, at the latest before Accept is sent,
  because the campaign host signs the offer as stored.
- An enabled co-op host market exists before the first save. First-open
  recovery remains local-only.
