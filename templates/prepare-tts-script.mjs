#!/usr/bin/env node
/**
 * prepare-tts-script.mjs — Deterministic Thai TTS Pronunciation Lock & Audit CLI.
 *
 * Converts a canonical Thai story script (`script/<slug>_script.txt`) into a
 * 100% consistent phonetic Thai voiceover script (`script/<slug>_tts.txt`) using
 * built-in Thai TTS fixes merged with story-specific `pronunciation.json`, so AI
 * TTS engines (ElevenLabs, Gemini TTS, Google Cloud, Botnoi, F5-TTS) never
 * mispronounce or flip-flop character names across a 1–4 hour story.
 *
 * Usage:
 *   node scripts/prepare-tts-script.mjs --in script/story_script.txt [--dict pronunciation.json] [--out script/story_tts.txt] [--audit] [--strict] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BUILTIN_THAI_TTS_FIXES = Object.freeze({
  // Classic Thai literary / Pali-Sanskrit names & titles
  "จันทโครพ": "จันทะโครบ",
  "จันทรโครพ": "จันทะโครบ",
  "ศรีธนญชัย": "สีทะนนชัย",
  "พระมหากษัตริย์": "พระมะหากะสัด",
  "กษัตริย์": "กะสัด",
  "จักรพรรดิ": "จักกะพัด",
  "พระฤๅษี": "พระรือสี",
  "ฤๅษี": "รือสี",
  "พราหมณ์": "พราม",
  "หิมพานต์": "หิมมะพาน",
  "สุพรรณมัจฉา": "สุพันมัดฉา",
  "มุจลินท์": "มุดจะลิน",
  "ทศกัณฐ์": "ทดสะกัน",
  "อินทรชิต": "อินทะระชิด",
  "พันธุรัต": "พันทุรัด",
  "อัครมหาเสนาบดี": "อักคะระมะหาเสนาบอดี",
  "เสนาบดี": "เสนาบอดี",
  "พระราชดำรัส": "พระราดชะดำหรัด",
  "พระมเหสี": "พระมะเหสี",
  // Abbreviations & symbols frequently misread by Thai TTS
  "ร.10": "รัชชะกานที่สิบ",
  "ร.9": "รัชชะกานที่เก้า",
  "ร.8": "รัชชะกานที่แปด",
  "ร.7": "รัชชะกานที่เจ็ด",
  "ร.6": "รัชชะกานที่หก",
  "ร.5": "รัชชะกานที่ห้า",
  "ร.4": "รัชชะกานที่สี่",
  "ร.3": "รัชชะกานที่สาม",
  "ร.2": "รัชชะกานที่สอง",
  "ร.1": "รัชชะกานที่หนึ่ง",
  "พ.ศ.": "พุดทะสักกะหลาด ",
  "ค.ศ.": "คริดตะสักกะหลาด ",
  "ฯลฯ": "ละ",
  // Safe compound "ทาส" (slave) fixes — never touches "ทาสี" (paint) or "ทาสา"
  "กระท่อมทาส": "กระท่อมทาด",
  "ทาสรับใช้": "ทาดรับใช้",
  "เป็นทาส": "เป็นทาด",
  "บ่าวทาส": "บ่าวทาด",
  "หรือทาส": "หรือทาด",
  // Common Thai reduplicatives (ไม้ยมก ๆ) expanded deterministically for neural TTS
  "ค่อยๆ": "ค่อยค่อย",
  "ใกล้ๆ": "ใกล้ใกล้",
  "เรื่อยๆ": "เรื่อยเรื่อย",
  "สดๆ": "สดสด",
  "ดิบๆ": "ดิบดิบ",
  "หยาบๆ": "หยาบหยาบ",
  "เรียบๆ": "เรียบเรียบ",
  "อ่อนๆ": "อ่อนอ่อน",
  "ง่ายๆ": "ง่ายง่าย",
  "แท้ๆ": "แท้แท้",
  "แคบๆ": "แคบแคบ",
  "จริงๆ": "จริงจริง",
  "แน่ๆ": "แน่แน่",
  "เฉยๆ": "เฉยเฉย",
  "เบาๆ": "เบาเบา",
  "ใดๆ": "ใดใด",
  "ลึกๆ": "ลึกลึก",
  "จางๆ": "จางจาง",
  "ต่างๆ": "ต่างต่าง",
  "ดีๆ": "ดีดี",
  "ดวงๆ": "ดวงดวง",
  "ลิบๆ": "ลิบลิบ",
  "เสี่ยงๆ": "เสี่ยงเสี่ยง",
  "จ้ำๆ": "จ้ำจ้ำ",
  "ลอยๆ": "ลอยลอย",
  "เล็กๆ": "เล็กเล็ก",
  "น้อยๆ": "น้อยน้อย",
  "ช้าๆ": "ช้าช้า",
  "เร็วๆ": "เร็วเร็ว",
  "เงียบๆ": "เงียบเงียบ",
  "สบายๆ": "สบายสบาย",
  "อื่นๆ": "อื่นอื่น"
});

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Load story pronunciation dictionary from JSON.
 * Supports either flat `{ "จันทโครพ": "จันทะโครบ" }` or
 * `{ "replacements": { ... }, "ignoreAudit": [ ... ] }`.
 */
export function loadPronunciationDict(dictPath) {
  if (!dictPath || !fs.existsSync(dictPath)) {
    return { replacements: {}, ignoreAudit: [] };
  }
  const raw = JSON.parse(fs.readFileSync(dictPath, "utf8"));
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    if (raw.replacements && typeof raw.replacements === "object") {
      return {
        replacements: { ...raw.replacements },
        ignoreAudit: Array.isArray(raw.ignoreAudit) ? raw.ignoreAudit.map(String) : []
      };
    }
    const replacements = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith("_") || k === "ignoreAudit") continue;
      if (typeof v === "string") replacements[k] = v;
    }
    return {
      replacements,
      ignoreAudit: Array.isArray(raw.ignoreAudit) ? raw.ignoreAudit.map(String) : []
    };
  }
  throw new Error(`Invalid pronunciation.json format in ${dictPath}`);
}

/**
 * Deterministically apply longest-match-first phonetic replacements.
 */
export function prepareTtsScript(sourceText, customDict = {}, opts = {}) {
  const useBuiltins = opts.useBuiltins !== false;
  const merged = {
    ...(useBuiltins ? BUILTIN_THAI_TTS_FIXES : {}),
    ...(customDict || {})
  };

  // Sort keys longest-first so compound words (e.g. พระมหากษัตริย์) replace before substrings (กษัตริย์)
  const keys = Object.keys(merged)
    .filter((k) => k && typeof merged[k] === "string")
    .sort((a, b) => b.length - a.length);

  let text = String(sourceText || "");
  const stats = [];

  for (const key of keys) {
    const val = merged[key];
    if (key === val) continue;
    const re = new RegExp(escapeRegExp(key), "g");
    let count = 0;
    text = text.replace(re, () => {
      count++;
      return val;
    });
    if (count > 0) {
      stats.push({ from: key, to: val, count });
    }
  }

  if (useBuiltins) {
    let naCount = 0;
    text = text.replace(/(^|\s)ณ(\s)/g, (_, pre, post) => {
      naCount++;
      return `${pre}นะ${post}`;
    });
    if (naCount > 0) {
      stats.push({ from: " ณ ", to: " นะ ", count: naCount });
    }
  }

  // Collapse accidental double spaces introduced by abbreviation expansions while preserving newlines
  text = text.replace(/[^\S\r\n]{2,}/g, " ");
  return { text, stats, mergedDict: merged };
}

/**
 * Audit a TTS script for remaining pronunciation traps:
 *  - Raw Latin/English words ([A-Za-z]{2,})
 *  - Raw abbreviations (ร.2, พ.ศ., ค.ศ., %)
 *  - Raw Arabic numbers (\d+)
 *  - Unmapped tricky Thai words (archaic ฤ/ฤๅ, silent-karan ์, ฐ/ฑ/ฒ, ทร/ศร clusters)
 */
export function auditTtsText(ttsText, opts = {}) {
  const text = String(ttsText || "");
  const ignoreSet = new Set(opts.ignoreAudit || []);
  const mappedTargets = new Set(Object.values(opts.mergedDict || {}));

  const english = new Map();
  for (const m of text.matchAll(/\b[A-Za-z][A-Za-z0-9'-]{1,}\b/g)) {
    const tok = m[0];
    if (ignoreSet.has(tok)) continue;
    english.set(tok, (english.get(tok) || 0) + 1);
  }

  const abbrevs = new Map();
  for (const m of text.matchAll(/(?:ร\.\s*\d+|พ\.ศ\.|ค\.ศ\.|ฯลฯ|%)/g)) {
    const tok = m[0];
    abbrevs.set(tok, (abbrevs.get(tok) || 0) + 1);
  }

  const numbers = new Map();
  for (const m of text.matchAll(/\b\d[\d,.]*\b/g)) {
    const tok = m[0];
    numbers.set(tok, (numbers.get(tok) || 0) + 1);
  }

  const trickyThai = new Map();
  const thaiTokenRe = /[\u0E00-\u0E7F]{3,}/g;
  const trickyClusterRe = /(?:ฤๅ|ฤ|์|ฐ|ฑ|ฒ|พราหม|กษัตร|จักร|โครพ|ศร|ทร|ๆ|สวรรค์|ยักษ์|สาส์น|อำมาตย์|พินาศ|วิเศษ|โกรธ)/;
  for (const m of text.matchAll(thaiTokenRe)) {
    const tok = m[0];
    if (ignoreSet.has(tok) || mappedTargets.has(tok)) continue;
    if (trickyClusterRe.test(tok) || /(?:ทาส(?![ีา])|พิษ)/.test(tok)) {
      trickyThai.set(tok, (trickyThai.get(tok) || 0) + 1);
    }
  }
  const naMatches = text.match(/(?:^|\s)ณ(?=\s|$)/g);
  if (naMatches && naMatches.length > 0 && !ignoreSet.has("ณ")) {
    trickyThai.set("ณ", (trickyThai.get("ณ") || 0) + naMatches.length);
  }
  const standaloneTraps = text.match(/(?:ทาส(?![ีา])|พิษ)/g);
  if (standaloneTraps) {
    for (const tok of standaloneTraps) {
      if (ignoreSet.has(tok) || mappedTargets.has(tok)) continue;
      trickyThai.set(tok, (trickyThai.get(tok) || 0) + 1);
    }
  }

  const toSorted = (map) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([token, count]) => ({ token, count }));

  return {
    english: toSorted(english),
    abbrevs: toSorted(abbrevs),
    numbers: toSorted(numbers),
    trickyThai: toSorted(trickyThai)
  };
}

function parseCliArgs(argv) {
  const opts = {
    inPath: "",
    outPath: "",
    dictPath: "",
    audit: false,
    strict: false,
    noBuiltins: false,
    json: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === "--in" || a === "-i") && argv[i + 1]) opts.inPath = argv[++i];
    else if ((a === "--out" || a === "-o") && argv[i + 1]) opts.outPath = argv[++i];
    else if ((a === "--dict" || a === "-d") && argv[i + 1]) opts.dictPath = argv[++i];
    else if (a === "--audit") opts.audit = true;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--no-builtins") opts.noBuiltins = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node scripts/prepare-tts-script.mjs --in <script.txt> [--dict pronunciation.json] [--out <script_tts.txt>] [--audit] [--strict] [--no-builtins] [--json]"
      );
      process.exit(0);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.inPath) {
    console.error("Missing required --in <script.txt>");
    process.exit(1);
  }
  const absIn = path.resolve(opts.inPath);
  if (!fs.existsSync(absIn)) {
    console.error(`Input script not found: ${absIn}`);
    process.exit(1);
  }

  // Auto-discover sibling or parent pronunciation.json if --dict not explicitly passed
  let absDict = opts.dictPath ? path.resolve(opts.dictPath) : "";
  if (!absDict) {
    const candidates = [
      path.join(path.dirname(absIn), "pronunciation.json"),
      path.join(path.dirname(path.dirname(absIn)), "pronunciation.json")
    ];
    absDict = candidates.find((p) => fs.existsSync(p)) || "";
  }

  const parsedDict = loadPronunciationDict(absDict);
  const srcText = fs.readFileSync(absIn, "utf8");
  const res = prepareTtsScript(srcText, parsedDict.replacements, {
    useBuiltins: !opts.noBuiltins
  });

  const absOut = opts.outPath
    ? path.resolve(opts.outPath)
    : path.join(path.dirname(absIn), `${path.parse(absIn).name}_tts.txt`);

  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, res.text, "utf8");

  const audit = opts.audit || opts.strict
    ? auditTtsText(res.text, { ignoreAudit: parsedDict.ignoreAudit, mergedDict: res.mergedDict })
    : null;

  if (opts.json) {
    console.log(JSON.stringify({ inPath: absIn, outPath: absOut, dictPath: absDict || null, stats: res.stats, audit }, null, 2));
  } else {
    console.log(`[prepare-tts] Wrote ${absOut} (${res.stats.length} rule(s) applied)`);
    if (absDict) console.log(`[prepare-tts] Loaded story dict: ${absDict}`);
    for (const s of res.stats) {
      console.log(`  - "${s.from}" -> "${s.to}" (${s.count}x)`);
    }
    if (audit) {
      if (audit.abbrevs.length) console.log(`  [AUDIT:ABBREV] ${audit.abbrevs.map((x) => `${x.token}(${x.count})`).join(", ")}`);
      if (audit.english.length) console.log(`  [AUDIT:ENGLISH] ${audit.english.map((x) => `${x.token}(${x.count})`).join(", ")}`);
      if (audit.numbers.length) console.log(`  [AUDIT:NUMBERS] ${audit.numbers.map((x) => `${x.token}(${x.count})`).join(", ")}`);
      if (audit.trickyThai.length) {
        console.log(
          `  [AUDIT:TRICKY-THAI] Review & add to pronunciation.json if misread: ${audit.trickyThai
            .slice(0, 15)
            .map((x) => `${x.token}(${x.count})`)
            .join(", ")}`
        );
      }
      if (!audit.abbrevs.length && !audit.english.length && !audit.numbers.length && !audit.trickyThai.length) {
        console.log("  [AUDIT] Clean — zero unmapped pronunciation traps detected.");
      }
    }
  }

  if (opts.strict && audit && (audit.abbrevs.length > 0 || audit.english.length > 0)) {
    process.exit(1);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
