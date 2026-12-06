#!/usr/bin/env node
/**
 * Builds the e2e fixture dungeon in tools/e2e/fx/ from examples/sample-dungeon:
 * the files on disk (images are served by Vite from there) and fx/files.json,
 * which the mocked backend loads.
 *
 *   node tools/e2e/fixture.mjs              # the committed sample (git HEAD)
 *   node tools/e2e/fixture.mjs --worktree   # the sample as it is on disk now
 *
 * Drivers can then change fx/files.json (e.g. add notes or combatants) before
 * loading the page: see the `patch` option of startHarness() in lib.mjs.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const SAMPLE = "examples/sample-dungeon";
const FX = path.join(here, "fx");
const fromWorktree = process.argv.includes("--worktree");

const git = (...a) => execFileSync("git", a, { cwd: root, maxBuffer: 64 << 20 });
const list = fromWorktree
  ? (function walk(d) {
      return fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) =>
        e.name === ".dungeon-dm" || e.name === ".trash" ? [] : e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`],
      );
    })(SAMPLE)
  : git("ls-files", SAMPLE).toString().trim().split("\n");

fs.rmSync(FX, { recursive: true, force: true });
const out = { dungeon: {}, notes: {}, attachments: [] };
for (const file of list) {
  const rel = path.relative(SAMPLE, file);
  const data = fromWorktree ? fs.readFileSync(path.join(root, file)) : git("show", `HEAD:${file}`);
  fs.mkdirSync(path.dirname(path.join(FX, rel)), { recursive: true });
  fs.writeFileSync(path.join(FX, rel), data);
  if (rel.startsWith("notes/")) {
    const n = rel.slice(6);
    if (n.endsWith(".md")) out.notes[n] = data.toString();
    else out.attachments.push(n);
  } else if (/\.(json|md)$/.test(rel)) out.dungeon[rel] = data.toString();
}
fs.writeFileSync(path.join(FX, "files.json"), JSON.stringify(out));

// Short generated tones standing in for the music sources' audio (see frame.ts).
function wav(seconds, sample) {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i / rate))) * 12000), 44 + i * 2);
  return buf;
}
const tone = (f) => (t) => Math.sin(2 * Math.PI * f * t) * 0.6;
const noise = () => Math.random() * 2 - 1;
fs.mkdirSync(path.join(FX, "audio"), { recursive: true });
for (const [name, seconds, sample] of [
  ["music-a.wav", 8, tone(440)],
  ["music-b.wav", 8, tone(523)],
  ["music-c.wav", 8, tone(330)],
  ["amb-a.wav", 6, () => noise() * 0.3],
  ["amb-b.wav", 6, (t) => noise() * 0.2 * (1 + Math.sin(t * 9))],
  ["amb-c.wav", 6, (t) => noise() * 0.15 + tone(110)(t) * 0.2],
  ["amb-loop.wav", 3, (t) => noise() * 0.2],
])
  fs.writeFileSync(path.join(FX, "audio", name), wav(seconds, sample));
console.log(`fixture: ${Object.keys(out.dungeon).length} dungeon files, ${Object.keys(out.notes).length} notes, ${out.attachments.length} attachments (${fromWorktree ? "worktree" : "HEAD"})`);
