# Recover fixed spreadable material markers

## Why
Canonical armor and structure critical cells are lost on custom save. Pinned Java 48fcb2f64 shares one fixed mount per exact marker identity (MtfFile.java:1054-1066).

## What Changes
Recover each marker identity as one fixed spreadable mount. Preserve its full allocation through save, reopen, preview and material changes. Existing spreadSlots carry all additional locations; saved equipment contains one record per identity and criticalSlots carries every original cell.

## Impact
Owning modules: unit recovery, equipment material helpers, construction projection, preview. Occupied slot counts increase to include canonical marker cells. No equipment mass or heat is added. No other recovery lane changes.
