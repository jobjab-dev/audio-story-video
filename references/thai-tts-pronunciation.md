# Thai TTS Pronunciation Lock Guide (`pronunciation.json` + `prepare-tts-script.mjs`)

> **Progressive Disclosure Reference:** Load during **Step 0.5 (Script Writing)** and **Step 7 (Shorts Script)** whenever generating Thai scripts for AI TTS / Voice-Cloning (ElevenLabs, Gemini TTS, Google Cloud, Botnoi, F5-TTS).

---

## 1. The Dual-Copy Rule (Never Mix Visual Spelling & Spoken TTS Spelling)

Thai TTS models frequently misread or flip-flop Pali/Sanskrit proper nouns, archaic vowels (`ฤ`, `ฤๅ`), silent consonants (`์`), royal abbreviations (`ร.2`), and foreign names across long 1–4 hour scripts (e.g., reading **`จันทโครพ`** correctly in one sentence, then splitting it awkwardly as **`จันทโค-รพ`** in the next).

Keep TWO cleanly separated layers:
1. **Canonical Spelling (Human Reading & SEO):** Use proper dictionary Thai (`จันทโครพ`, `พระฤๅษี`, `พราหมณ์`, `กษัตริย์`, `ร.2`) in `script/<slug>_script.txt`, `YOUTUBE_METADATA.md`, Title Cards, and Thumbnails.
2. **Phonetic TTS Copy (AI Voiceover Only):** Generate `script/<slug>_tts.txt` via `scripts/prepare-tts-script.mjs` using `stories/<slug>/pronunciation.json` so **every single occurrence** of every tricky name is spelled identically in unambiguous phonetic Thai before sending to TTS.

---

## 2. Story Pronunciation Dictionary (`stories/<slug>/pronunciation.json`)

Before sending ANY script (long video OR Short) to TTS, create `stories/<slug>/pronunciation.json` listing every character name, place name, royal/archaic term, foreign name, and homograph in that story:

```json
{
  "replacements": {
    "จันทโครพ": "จันทะโครบ",
    "นางโมรา": "นางโมรา",
    "พระฤๅษี": "พระรือสี",
    "พราหมณ์": "พราม",
    "กษัตริย์": "กะสัด",
    "หิมพานต์": "หิมมะพาน",
    "ร.2": "รัชชะกานที่สอง",
    "Napoleon": "นะโปเลียน"
  },
  "ignoreAudit": ["ทรง", "ทราย", "ทราบ"]
}
```

### Thai Phonetic Writing Rules for TTS
- **Break silent/ambiguous Pali-Sanskrit clusters cleanly into spoken syllables:**
  - `จันทโครพ` ➔ `จันทะโครบ` (NEVER insert `+` or `-` mid-word, which causes unnatural pauses)
  - `ศรีธนญชัย` ➔ `สีทะนนชัย`
  - `พราหมณ์` ➔ `พราม`, `พระฤๅษี` ➔ `พระรือสี`, `กษัตริย์` ➔ `กะสัด`, `จักรพรรดิ` ➔ `จักกะพัด`, `หิมพานต์` ➔ `หิมมะพาน`
- **Spell out ALL abbreviations, digits, and symbols:**
  - `ร.2` ➔ `รัชชะกานที่สอง`, `พ.ศ. 2350` ➔ `พุดทะสักกะหลาด สองพันสามร้อยห้าสิบ`, `50%` ➔ `ห้าสิบเปอเซ็น`
- **Transliterate every foreign/English name into spoken Thai:**
  - `Schrödinger` ➔ `ชเรอดิงเงอ`, `Cleopatra` ➔ `คลีโอพัดตรา`
- **Disambiguate Thai homographs by context:**
  - `เพลา` (time) ➔ `เพลา` vs `เพลา` (axle) ➔ `เพลา` (or spell `เพลา` time as `เวลา` / `เพลาเย็น` if TTS misreads it)
  - `สระน้ำ` ➔ `สะน้ำ` vs `สระผม` ➔ `สะผม`

---

## 3. CLI Workflow (`scripts/prepare-tts-script.mjs`)

```powershell
# Convert canonical script -> phonetic TTS script + audit remaining traps:
node scripts\prepare-tts-script.mjs --in stories\<slug>\script\<slug>_script.txt --dict stories\<slug>\pronunciation.json --out stories\<slug>\script\<slug>_tts.txt --audit

# Also run on Short scripts using the exact same pronunciation.json:
node scripts\prepare-tts-script.mjs --in stories\<slug>\script\<slug>_short01_script.txt --dict stories\<slug>\pronunciation.json --out stories\<slug>\script\<slug>_short01_tts.txt --audit --strict
```

- Built-in dictionary (`BUILTIN_THAI_TTS_FIXES`) handles common Thai literary/royal/abbreviation traps automatically; `pronunciation.json` overrides or extends them per story.
- `--audit` flags any remaining untransliterated English words, raw abbreviations, raw digits, and unmapped tricky Thai clusters (`ฤ`, `ฤๅ`, `์`, `ฐ`, `ฑ`, `ฒ`, `ทร`, `ศร`) BEFORE you spend TTS credits.
