import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.stream.Stream;

import com.fasterxml.jackson.databind.ObjectMapper;
import megamek.client.ui.clientGUI.calculationReport.TextCalculationReport;
import megamek.common.Configuration;
import megamek.common.equipment.*;
import megamek.common.loaders.MekFileParser;
import megamek.common.units.Entity;

/**
 * Writes what MegaMek itself says every unit file and every item costs, one JSON object per line.
 * Run from a MegaMek release folder: PriceReference (mekfiles folder) (units.jsonl) (equipment.jsonl).
 */
public final class PriceReference {
    static final ObjectMapper JSON = new ObjectMapper();

    static Map<String, Object> unit(Path root, Path file) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("file", root.relativize(file).toString());
        try {
            Entity entity = new MekFileParser(file.toFile()).getEntity();
            TextCalculationReport report = new TextCalculationReport();
            row.put("chassis", entity.getChassis());
            row.put("clanChassisName", entity.getClanChassisName());
            row.put("model", entity.getModel());
            row.put("mulId", entity.getMulId());
            row.put("kind", entity.getClass().getSimpleName());
            row.put("weight", entity.getWeight());
            row.put("clan", entity.isClan());
            row.put("mixed", entity.isMixedTech());
            row.put("omni", entity.isOmni());
            row.put("cost", entity.getCost(report, false));
            row.put("dry", entity.getCost(true));
            row.put("priceMultiplier", entity.getPriceMultiplier());
            row.put("report", report.toString());
        } catch (Throwable error) {
            row.put("error", error.toString());
        }
        return row;
    }

    static Map<String, Object> item(EquipmentType type) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("internalName", type.getInternalName());
        row.put("name", type.getName());
        row.put("names", Collections.list(type.getNames()));
        row.put("kind", type instanceof AmmoType ? "ammo" : type instanceof WeaponType ? "weapon"
              : type instanceof ArmorType ? "armor" : "misc");
        row.put("clan", type.isClan());
        row.put("variable", type.isVariableCost());
        row.put("cost", type.getRawCost());
        if (type instanceof AmmoType ammo) {
            row.put("shots", ammo.getShots());
            row.put("kgPerShot", ammo.getKgPerShot());
        }
        if (type instanceof ArmorType armor) row.put("costPerTon", armor.getCost());
        return row;
    }

    static void write(Path target, Collection<Map<String, Object>> rows, String key) throws Exception {
        List<Map<String, Object>> sorted = new ArrayList<>(rows);
        sorted.sort(Comparator.comparing((Map<String, Object> row) -> String.valueOf(row.get(key))));
        try (PrintStream out = new PrintStream(target.toFile(), StandardCharsets.UTF_8)) {
            for (Map<String, Object> row : sorted) out.println(JSON.writeValueAsString(row));
        }
    }

    public static void main(String[] args) throws Exception {
        Path root = Path.of(args[0]).toAbsolutePath();
        Configuration.setUnitsDir(root.toFile());
        EquipmentType.initializeTypes();
        List<Path> files;
        try (Stream<Path> all = Files.walk(root)) {
            files = all.filter(one -> one.toString().matches(".*\\.(mtf|blk)$")).sorted().toList();
        }
        Collection<Map<String, Object>> units = new ConcurrentLinkedQueue<>();
        files.parallelStream().forEach(file -> units.add(unit(root, file)));
        write(Path.of(args[1]), units, "file");
        write(Path.of(args[2]), Collections.list(EquipmentType.getAllTypes()).stream()
              .map(PriceReference::item).toList(), "internalName");
        System.out.println(units.size() + " units, " + units.stream().filter(row -> row.containsKey("error")).count() + " errors");
        System.exit(0);
    }
}
