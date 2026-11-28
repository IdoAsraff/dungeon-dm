/**
 * The bundled 5e System Reference Document 5.1 (2014) data: monsters,
 * conditions, equipment, magic items and spells. SRD content by Wizards of the Coast, CC-BY-4.0 (see README).
 */
import monstersJson from "./data/monsters.json";
import conditionsJson from "./data/conditions.json";
import conditionIconsJson from "./data/conditionIcons.json";
import itemsJson from "./data/items.json";
import spellsJson from "./data/spells.json";
import { safeFileName } from "../lib/wikiLinks";
import type { Statblock } from "./statblock";

export const SRD_FOLDER = "SRD";
export const SRD_MONSTERS = `${SRD_FOLDER}/Monsters`;
export const SRD_CONDITIONS = `${SRD_FOLDER}/Conditions`;
// Items sit one folder deeper so a same-named monster (Mule, Mastiff...) wins a bare [[link]].
export const SRD_EQUIPMENT = `${SRD_FOLDER}/Items/Equipment`;
export const SRD_MAGIC_ITEMS = `${SRD_FOLDER}/Items/Magic Items`;
export const SRD_SPELLS = `${SRD_FOLDER}/Spells`;

export const SRD_CREDIT =
  "Rules text: System Reference Document 5.1 by Wizards of the Coast LLC, licensed under CC-BY-4.0. Condition and quick-reference icons: game-icons.net (CC BY 3.0). Quick reference: crobi/dnd5e-quickref (MIT).";

export type SrdMonster = Statblock & { id: string };
export interface SrdCondition {
  id: string;
  name: string;
  /** Markdown ("- " bullet lines). */
  desc: string;
}

/** An equipment, magic item or spell entry: a subtitle line, a few facts and markdown-ish text (lines). */
export interface SrdText {
  id: string;
  name: string;
  sub: string;
  facts: [string, string][];
  desc: string;
}

export const SRD_MONSTER_LIST = monstersJson as unknown as SrdMonster[];
export const SRD_EQUIPMENT_LIST = itemsJson.equipment as SrdText[];
export const SRD_MAGIC_ITEM_LIST = itemsJson.magic as SrdText[];
export const SRD_SPELL_LIST = spellsJson as SrdText[];
type TextKind = "item" | "magic" | "spell";
const TEXT_LISTS: Record<TextKind, SrdText[]> = { item: SRD_EQUIPMENT_LIST, magic: SRD_MAGIC_ITEM_LIST, spell: SRD_SPELL_LIST };
const TEXT_FOLDERS: Record<TextKind, string> = { item: SRD_EQUIPMENT, magic: SRD_MAGIC_ITEMS, spell: SRD_SPELLS };
const textById = Object.fromEntries(
  Object.entries(TEXT_LISTS).map(([k, list]) => [k, new Map(list.map((t) => [t.id, t]))]),
) as Record<TextKind, Map<string, SrdText>>;
export const SRD_CONDITION_LIST = conditionsJson as SrdCondition[];
const monsterById = new Map(SRD_MONSTER_LIST.map((m) => [m.id, m]));
const conditionById = new Map(SRD_CONDITION_LIST.map((c) => [c.id, c]));

/** Icon file name (in /rules-icons) for each condition id, plus "concentrating". */
export const CONDITION_ICONS = conditionIconsJson as Record<string, string>;

export function srdMonster(id: string): SrdMonster | null {
  return monsterById.get(id) ?? null;
}

export function srdCondition(id: string): SrdCondition | null {
  return conditionById.get(id) ?? null;
}

/** An equipment ("item"), magic item ("magic") or spell entry. */
export function srdText(kind: string, id: string): SrdText | null {
  return textById[kind as TextKind]?.get(id) ?? null;
}

export function iconUrl(icon: string): string {
  return `/rules-icons/${icon}.png`;
}

/** SRD documents shown in the Notes tree: "monster:goblin", "condition:prone", "item:longsword", "magic:bag-of-holding", "spell:fireball". */
export type SrdKind = "monster" | "condition" | TextKind;
export type SrdDocId = `${SrdKind}:${string}`;

export function srdDocTitle(id: string): string {
  const [kind, key] = splitSrdId(id);
  if (kind === "monster") return srdMonster(key)?.name ?? key;
  if (kind === "condition") return srdCondition(key)?.name ?? key;
  return srdText(kind, key)?.name ?? key;
}

export function splitSrdId(id: string): [SrdKind, string] {
  const i = id.indexOf(":");
  return [id.slice(0, i) as SrdKind, id.slice(i + 1)];
}

/** Link paths (without .md) of every SRD document, for the link index. */
export function srdLinkTargets(): { id: string; path: string }[] {
  return [
    ...SRD_MONSTER_LIST.map((m) => ({ id: `srd:monster:${m.id}`, path: `${SRD_MONSTERS}/${safeFileName(m.name)}` })),
    ...SRD_CONDITION_LIST.map((c) => ({ id: `srd:condition:${c.id}`, path: `${SRD_CONDITIONS}/${c.name}` })),
    ...(Object.keys(TEXT_LISTS) as TextKind[]).flatMap((k) =>
      TEXT_LISTS[k].map((t) => ({ id: `srd:${k}:${t.id}`, path: `${TEXT_FOLDERS[k]}/${safeFileName(t.name)}` })),
    ),
  ];
}
