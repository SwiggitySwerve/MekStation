// SPDX-License-Identifier: GPL-3.0-or-later
// Built against MegaMek 48fcb2f64 (GPL-3.0-or-later; https://github.com/MegaMek/MegaMek).

import java.nio.file.Path;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import megamek.common.equipment.*;
import megamek.common.util.AeroAVModCalculator;
import megamek.common.weapons.CLIATMWeapon;
import megamek.common.weapons.missiles.ATMWeapon;
import megamek.common.weapons.missiles.MMLWeapon;

/** Aerospace attack values of the standard-scale vehicle and aerospace weapons in MegaMek 48fcb2f64. */
public class WeaponAttackValues {
  public static void main(String[] args) throws Exception {
    EquipmentType.initializeTypes();
    var links = List.of(EquipmentType.get("ISArtemisIV"), EquipmentType.get("CLArtemisV"), EquipmentType.get("ISArtemisIVProto"));
    var result = new TreeMap<String, Object>();
    for (var iterator = EquipmentType.getAllTypes(); iterator.hasMoreElements();) {
      if (!(iterator.nextElement() instanceof WeaponType w) || w.isCapital() || w.isSubCapital()
        || w.hasFlag(WeaponType.F_INFANTRY) || w.hasFlag(WeaponType.F_BA_WEAPON)) continue;
      var row = new LinkedHashMap<String, Object>();
      row.put("internalName", w.getInternalName());
      row.put("name", w.getName());
      row.put("tech", w.isClan() ? "CLAN" : "INNER_SPHERE");
      row.put("aliases", Collections.list(w.getNames()));
      row.put("values", List.of(w.getShortAV(), w.getMedAV(), w.getLongAV(), w.getExtAV()));
      // What a linked Artemis IV, Artemis V or prototype Artemis adds.
      row.put("artemis", links.stream().map(link -> AeroAVModCalculator.calculateBonus(w, link, true)).toList());
      row.put("munitions", w instanceof MMLWeapon ? "mml" : w instanceof CLIATMWeapon || w instanceof ATMWeapon ? "atm" : "");
      result.put(w.getClass().getSimpleName(), row);
    }
    new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(Path.of(args[0]).toFile(), Map.of("revision", "48fcb2f64a1b3f2d575707ce5653dad64927b587", "weapons", result));
  }
}
