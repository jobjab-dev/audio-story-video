# Master BGM Library (10 Moods — Google Drive Sync & Context-Matched Mixing)

> **Canonical Source (Google Drive):**
> - **Folder Name:** `master_bgm_library_10moods`
> - **Folder URL:** `https://drive.google.com/drive/folders/19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD?usp=sharing`
> - **Folder ID:** `19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD`
> - **Local Cache Path:** `audio-library/master_bgm_library_10moods/` (gitignored; synced once via `rclone` using `--drive-root-folder-id`)
> - **Audio Standard:** 27 tracks (10 AI Instrumental + 17 CC0 1.0 Public Domain, 106.75 min total), all pre-normalized to **48 kHz Stereo, AAC 128 kbps, -16 LUFS**.

---

## 1. The 10 Context Moods (`normalized/<mood>/`)

Always read each part's transcript (`transcripts/parts_compact/partXX.txt` or `shortXX.txt`) and map every narrative beat/part to the matching mood folder below — **NEVER** assign one single mood blindly across an entire 1–4 hour story:

| Mood ID | Thai Context / Narrative Cue | Best Used For |
|---|---|---|
| `01_calm_worldbuilding` | ปูพื้นโลก / อธิบายกฎและสังคม | Opening exposition, geography, rules, daily life, calm setup |
| `02_curious_discovery` | สงสัย / สำรวจ / ค้นพบแนวคิดใหม่ | Science investigation, deduction, experiments, travel & wonder |
| `03_dreamlike_mystery` | ความฝัน / นิมิต / ลึกลับชวนพิศวง | Dreams, visions, supernatural hints, quiet enigmas |
| `04_cosmic_wonder` | มิติสูงกว่า / มหัศจรรย์จักรวาล | Higher dimensions, cosmos, breathtaking revelations, awe |
| `05_tension_suspense` | กดดัน / ระแวง / ซุ่มซ่อน | Creeping dread, conspiracies, stealth, rising danger |
| `06_dramatic_climax` | ปะทะ / ประกาศความจริง / ไคลแมกซ์ | Revolts, battles, confrontations, major turning points |
| `07_ominous_authority` | อำนาจมืด / สภา / คำพิพากษา | High councils, tyrants, trials, cold institutional power |
| `08_melancholy_solitude` | เศร้า / โดดเดี่ยว / ห้องขัง | Loss, exile, prison, grief, quiet tragic reflection |
| `09_warm_nostalgia` | อบอุ่น / ครอบครัว / ความทรงจำ | Family bonds, mentorship, gentle memories, tenderness |
| `10_hopeful_epilogue` | ความหวัง / บทส่งท้าย / ลอยสู่ฟ้า | Resolution, transcendence, bittersweet or uplifting endings |

---

## 2. Authoring `stories/<slug>/audio/bgm/bgm_schedule.json`

After Step 1 creates `audio/chunks/part01..NN.m4a` (and optional `short01..NN.m4a`) + transcripts, author `stories/<slug>/audio/bgm/bgm_schedule.json` mapping each chunk to 1 or more timed mood segments (or omit `duration_sec` on a single-mood part so `apply-bgm-library.mjs` auto-probes the exact `ffprobe` duration):

```json
{
  "libraryDriveFolderId": "19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD",
  "gainDb": -10.0,
  "xfadeSec": 4.0,
  "chunks": {
    "part01": [
      { "label": "world_intro", "mood": "01_calm_worldbuilding", "duration_sec": 180.0 },
      { "label": "first_clue", "mood": "02_curious_discovery" }
    ],
    "part02": [
      { "label": "council_shadow", "mood": "07_ominous_authority" }
    ],
    "short01": [
      { "label": "hook_mystery", "mood": "05_tension_suspense" }
    ]
  }
}
```

- **Multi-Mood Inside One Part:** If a 5-minute part shifts emotion halfway through, list 2+ segments with `duration_sec` on the earlier segments and omit `duration_sec` on the final segment (automatically filled to match exact voiceover duration to `0.000s`).
- **Level Calibration:** Library tracks are mastered at `-16 LUFS`. Default `gainDb: -10.0` yields `~-26 LUFS` under `-14 LUFS` narration (clear, warm cinema bed with zero speech masking).

---

## 3. Execution (Local PC vs. Gemini Cloud)

### Local / Windows PowerShell (1 Command — Auto-Syncs Drive + Mixes All Chunks)
```powershell
# Auto-syncs master_bgm_library_10moods from Google Drive once (via rclone) -> builds equal-power 4s crossfade BGM -> mixes under audio/chunks/*.m4a
node scripts\apply-bgm-library.mjs --project stories\<slug>
```
- **Non-Destructive Backup:** Before mixing, raw voiceover chunks are backed up once to `stories/<slug>/audio/chunks_raw/` so re-running with a tweaked `bgm_schedule.json` or `--gain-db -12` never double-mixes BGM!
- **Pre-Render Advantage:** Because BGM is baked into `audio/chunks/partXX.m4a` BEFORE `pack-colab.mjs` / `runpod-runner.mjs`, RunPod/Colab copies audio with `-c:a copy` (zero re-encoding, 0.000s drift, zero GPU overhead).

### Gemini Cloud Mode
- Use Google Drive tools (`drive:search_files` with `parentId = '19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD'` and `drive:download_file_content`) to pull only the needed mood tracks + `build_episode_bgm.py` into the VM sandbox, run `build_episode_bgm.py` (streaming equal-power 4s crossfade, ~20 MB RAM), and mix into `audio/chunks/partXX.m4a` before packaging the delivery ZIPs.
