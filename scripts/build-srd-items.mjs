#!/usr/bin/env node
/**
 * Builds the bundled SRD 5.1 (2014) equipment, magic items and spells from
 * 5e-bits/5e-database (SRD content CC-BY-4.0, database MIT):
 *   https://github.com/5e-bits/5e-database
 *
 * Usage:
 *   node scripts/build-srd-items.mjs <path to 5e-database checkout>
 *
 * Only these files of the checkout are read (src/2014/en/): 5e-SRD-Equipment.json,
 * 5e-SRD-Magic-Items.json, 5e-SRD-Spells.json, 5e-SRD-Weapon-Properties.json.
 * Writes src/rules/data/{items,spells}.json as SrdText entries (see src/rules/srd.ts).
 */
import fs from "node:fs";
import path from "node:path";

const [dbDir] = process.argv.slice(2);
if (!dbDir) {
  console.error("usage: node scripts/build-srd-items.mjs <5e-database dir>");
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const srd = (name) => JSON.parse(fs.readFileSync(path.join(dbDir, "src/2014/en", name), "utf8"));

const cost = (c) => (c ? `${c.quantity.toLocaleString("en-US")} ${c.unit}` : null);
const weight = (w) => (w ? `${w} lb.` : null);
const facts = (list) => list.filter(([, v]) => v !== null && v !== undefined && v !== "");
const ordinal = (n) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

// ---- equipment -------------------------------------------------------------------------

const props = new Map(srd("5e-SRD-Weapon-Properties.json").map((p) => [p.index, p]));
const equipment = srd("5e-SRD-Equipment.json").map((e) => {
  const cat = e.equipment_category.index;
  let sub = e.gear_category?.name ?? e.equipment_category.name;
  let f = [["Cost", cost(e.cost)]];
  const desc = [...(e.desc ?? [])];
  if (cat === "weapon") {
    sub = `${e.category_range} Weapon`;
    const dmg = e.damage ? `${e.damage.damage_dice} ${e.damage.damage_type.name.toLowerCase()}` : null;
    const range = e.range?.long ? `${e.range.normal}/${e.range.long} ft.` : null;
    const thrown = e.throw_range ? `${e.throw_range.normal}/${e.throw_range.long} ft.` : null;
    f.push(["Damage", dmg], ["Two-handed", e.two_handed_damage?.damage_dice], ["Range", range ?? thrown], ["Weight", weight(e.weight)]);
    f.push(["Properties", (e.properties ?? []).map((p) => p.name).join(", ")]);
    for (const p of e.properties ?? []) {
      const d = props.get(p.index)?.desc;
      if (d?.length) desc.push(`**${p.name}.** ${d.join(" ")}`);
    }
    if (e.special?.length) desc.push(...e.special);
  } else if (cat === "armor") {
    sub = e.armor_category === "Shield" ? "Shield" : `${e.armor_category} Armor`;
    const ac = e.armor_class;
    const acText = e.armor_category === "Shield" ? `+${ac.base}` : ac.dex_bonus ? `${ac.base} + Dex modifier${ac.max_bonus ? ` (max ${ac.max_bonus})` : ""}` : `${ac.base}`;
    f.push(["Armor Class", acText], ["Strength", e.str_minimum ? `Str ${e.str_minimum}` : null], ["Stealth", e.stealth_disadvantage ? "Disadvantage" : null], ["Weight", weight(e.weight)]);
  } else if (cat === "mounts-and-vehicles") {
    sub = e.vehicle_category ?? sub;
    f.push(["Speed", e.speed ? `${e.speed.quantity} ${e.speed.unit}` : null], ["Carrying capacity", e.capacity], ["Weight", weight(e.weight)]);
  } else {
    f.push(["Weight", weight(e.weight)]);
    if (e.quantity && e.quantity > 1) f.push(["Quantity", String(e.quantity)]);
    if (e.contents?.length) desc.push(`**Contents.** ${e.contents.map((c) => (c.quantity > 1 ? `${c.item.name} (${c.quantity})` : c.item.name)).join(", ")}.`);
  }
  return { id: e.index, name: e.name, sub, facts: facts(f), desc: desc.join("\n") };
});

// ---- magic items -------------------------------------------------------------------------

const seen = new Set();
const magic = [];
for (const m of srd("5e-SRD-Magic-Items.json")) {
  if (seen.has(m.name)) continue; // "Potion of Healing" is listed twice (item and variant)
  seen.add(m.name);
  const [sub, ...rest] = m.desc;
  magic.push({ id: m.index, name: m.name, sub, facts: [], desc: rest.join("\n") });
}

// ---- spells --------------------------------------------------------------------------------

const spells = srd("5e-SRD-Spells.json").map((s) => {
  const school = s.school.name.toLowerCase();
  const sub = (s.level === 0 ? `${s.school.name} cantrip` : `${ordinal(s.level)}-level ${school}`) + (s.ritual ? " (ritual)" : "");
  const comps = s.components.join(", ") + (s.material ? ` (${s.material.charAt(0).toLowerCase()}${s.material.slice(1).replace(/\.$/, "")})` : "");
  const duration = s.concentration ? `Concentration, ${s.duration.charAt(0).toLowerCase()}${s.duration.slice(1)}` : s.duration;
  const desc = [...s.desc];
  if (s.higher_level?.length) desc.push(`**At Higher Levels.** ${s.higher_level.join(" ")}`);
  return {
    id: s.index,
    name: s.name,
    sub,
    facts: facts([
      ["Casting Time", s.casting_time],
      ["Range", s.range],
      ["Components", comps],
      ["Duration", duration],
      ["Classes", (s.classes ?? []).map((c) => c.name).join(", ")],
    ]),
    desc: desc.join("\n"),
  };
});

const out = path.join(root, "src/rules/data");
const byName = (a, b) => a.name.localeCompare(b.name);
fs.writeFileSync(path.join(out, "items.json"), JSON.stringify({ equipment: equipment.sort(byName), magic: magic.sort(byName) }));
fs.writeFileSync(path.join(out, "spells.json"), JSON.stringify(spells.sort(byName)));
console.log(`${equipment.length} equipment, ${magic.length} magic items, ${spells.length} spells`);
