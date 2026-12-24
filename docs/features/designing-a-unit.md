# Designing a Unit

## Start a Design

Open **Compendium** at `/compendium`, choose a stock unit and choose **Customize** to edit a copy in the customizer. To change a design you already saved, open it from **My Units** at `/units` and choose **Edit**. Capital ships open with **Open read-only**. You can compare their recorded values. Editing and design downloads are unavailable.

The customizer has editors for BattleMechs, vehicles, aerospace fighters and Small Craft, Battle Armor, infantry and ProtoMechs.

## Save to Your Library

Choose **Save to Library** in the customizer header. On narrow screens it shows only the save icon. The **Save Unit** dialog asks for a **Variant Designation**. Each later save of the same design adds a new version, and the design page shows the current one under **Version**.

A design started from a stock unit keeps that original, even through later copies. If you copy a design that has no recorded original, the copy remembers the source design and its saved version.

## Fix Build Issues

The BattleMech and vehicle editors keep their existing **Build Status**. The aerospace, Battle Armor, infantry and ProtoMech editors show a **Checks** control with a count of errors and warnings, or **OK** when the design passes. Choose it to list each issue with its suggestion. Where a control fixes the issue, a **Go to** button opens that tab and puts focus on the control. If the control is hidden, disabled or read-only, focus moves to the tab itself. The list only points the way. It never changes your design.

## Compare a Design

On a saved design's page, **Compare design** opens `/compare` for the version on that page. The base starts as the recorded original and is labelled **Recorded original**. On a stock unit's page, **Compare with saved design** keeps that stock unit as the base while you pick a design.

On `/compare`, switch between **Stock Units** and **Saved Design**. Open **Change Units** to choose the design and its **Version**, then a base from **Original**, **Stock** or **Saved**. A base you pick is labelled **Chosen base**. If the design has no recorded original, the page asks you to choose one. MekStation never guesses a base from names.

**Design statistics** and **Armor by location** list the design, the base and the signed change. At first they show only the rows that changed. Choose **Show all** to add unchanged rows and **Changes only** to hide them again. Front and rear armor are compared separately. Equipment is matched by item, location and facing, so a weapon that moves or turns appears as removed in one place and added in another. If the editor cannot read one side, the page compares it as recorded and warns that naming differences may show as changes.

Battle Armor comparisons show squad size and armor per trooper. Infantry comparisons include platoon counts and weapons. ProtoMechs show tonnage and armor by location.

## Check Battle Eligibility

A saved design's page shows **Battle Eligibility** with a **Combat** row and a **Solo Campaign** row. Each says **Eligible** or **Not Eligible**, and a refusal names the next step.

- **Combat** accepts saved BattleMechs on two, three or four legs, LAMs, vehicles, VTOLs, support vehicles, aerospace fighters, Small Craft, Battle Armor and infantry. QuadVees, ProtoMechs and capital ships cannot enter combat as saved designs.
- **Solo Campaign** enrolls saved BattleMechs, vehicles, aircraft, Battle Armor and infantry. Lost troopers are replaced between battles, for money and workshop time.

Saved fighters have been tested on the ground map only. The check covers the saved version on the page. Unsaved changes are not checked, so save to recheck. If the library holds a newer version, choose **Reload**. If the check fails, choose **Retry**. Starting a battle or a campaign checks the design again.

## Download a File

The design page offers **Download MTF** for BattleMechs and **Download BLK** for every other editable family. MekStation writes the file from the version on the page, imports it back with its own importer and compares the result with your design.

- When everything matches, the file downloads and the page says it was verified in MekStation. Other programs may read it differently.
- When something differs or the format cannot hold a saved detail, the page lists each difference. Choose **Download anyway** to keep the file or **Cancel**.
- When the file does not read back as this unit, nothing downloads and the page explains why.

If you saved a newer version in the meantime, reload the page first. Open **Read-back checks** to see what was compared. The file is named after the chassis and model. Library history and IDs stay in MekStation. BLK files carry no slot numbers.

## Import a File

In **My Units**, choose **Import Unit** and pick one JSON, MTF or BLK file. Each import creates a new library unit and never overwrites an existing one. If the name is already taken, type a **New variant** and import again.

A BLK import lists any **Construction issues** the BLK reader found apart from the **Import notes**, keeps the unit and offers **Review saved unit**. MTF and JSON imports do not check construction rules. A JSON file that MekStation could not reopen is refused with the fields to fix, and nothing is saved.
