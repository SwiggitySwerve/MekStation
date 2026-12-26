// SPDX-License-Identifier: GPL-3.0-or-later
// Built against MegaMek 48fcb2f64 (GPL-3.0-or-later; https://github.com/MegaMek/MegaMek).

import java.nio.file.*;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import megamek.common.enums.TechBase;
import megamek.common.equipment.*;

/** args: the names from `node export-names.mjs`, the facts file to write. */
public class ExportNameFacts {
    /** Own side first, then the file's prefix: BLKFile.java:328-333, MtfFile.java:1210-1212 (no prefix). */
    private static String read(String name, TechBase side, String prefix) {
        var type = EquipmentType.get(name, side);
        if (type == null && prefix != null) type = EquipmentType.get(prefix + name);
        return type == null ? null : type.getInternalName();
    }

    public static void main(String[] args) throws Exception {
        EquipmentType.initializeTypes();
        var mapper = new ObjectMapper();
        var names = new TreeMap<String, Object>();
        var types = new TreeMap<String, Object>();
        for (var node : mapper.readTree(Path.of(args[0]).toFile())) {
            var name = node.asText();
            // Inner Sphere, Clan, mixed Inner Sphere, mixed Clan, then a 'Mech file of either side.
            var read = Arrays.asList(read(name, TechBase.IS, "IS "), read(name, TechBase.CLAN, "Clan "),
                  read(name, null, "IS "), read(name, null, "Clan "),
                  read(name, TechBase.IS, null), read(name, TechBase.CLAN, null));
            names.put(name, new HashSet<>(read).size() == 1 ? read.get(0) : read);
            for (var id : read) {
                if (id == null) continue;
                var type = EquipmentType.get(id);
                Double weight = null;
                try {
                    var tons = type.getTonnage(null);
                    if (tons != EquipmentType.TONNAGE_VARIABLE) weight = tons;
                } catch (RuntimeException needsUnit) {
                    // The weight depends on the unit.
                }
                types.put(id, Arrays.asList(type instanceof AmmoType ? "ammunition" : "equipment",
                      type.isMixedTech() ? "ALL" : type.getTechBase().name(), weight));
            }
        }
        var out = new LinkedHashMap<String, Object>();
        out.put("revision", "48fcb2f64a1b3f2d575707ce5653dad64927b587");
        out.put("names", names);
        out.put("types", types);
        mapper.writerWithDefaultPrettyPrinter().writeValue(Path.of(args[1]).toFile(), out);
        java.lang.System.exit(0);
    }
}
