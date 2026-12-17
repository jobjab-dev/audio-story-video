# VoxCPM2 Cloned Narrator Voice Guide (`openbmb/VoxCPM2`)

## Why `openbmb/VoxCPM2` Is the Default Narrator Engine

Selected via blind listening test across 6 Thai voice-cloning models (`VoxCPM2 Base`, `SiangTTS`, `ThonburianTTS`, `F5-TTS-THAI v1`, `F5-TTS-TH-V2`, `OpenJaiTTS-v1.0`):

- **100% Commercial-Safe (`Apache-2.0`):** Safe for monetized YouTube (YPP) and Facebook video channels with zero non-commercial restrictions.
- **48 kHz Studio Output:** Native AudioVAE V2 super-resolution (no metallic 24 kHz vocoder artifacts), natural Thai storytelling prosody & pauses.
- **Zero Auth Lock-In:** Public Hugging Face repo (`gated=False`, no `HF_TOKEN` needed).
- **Ultra-Low Cost on RunPod GPU:** ~\$0.01 (~0.35 THB) per 60-second Short, ~\$0.15–\$0.25 (~5–9 THB) per 45-minute unabridged story on RTX 4090 / 3090 / A4500 (`terminateOnExit=true`).

---

## Voice Profile Setup (`myvoice/` — Private & Gitignored)

Keep personal voice reference audio strictly inside `myvoice/` (which is listed in `.gitignore` so personal recordings are never committed to Git):

1. `myvoice/narrator_ref.wav` — Clean 3–10 second mono 24 kHz WAV slice (`highpass=f=80, loudnorm=I=-16:TP=-1.5:LRA=11`, zero background noise or heavy breaths).
2. `myvoice/voice-profile.json` — Copy from `templates/voice-profile.example.json` and fill in `refAudio` and exact spoken `refText`:
   ```json
   {
     "name": "user-narrator-default",
     "engine": "voxcpm2",
     "model": "openbmb/VoxCPM2",
     "license": "Apache-2.0",
     "commercialOk": true,
     "sampleRate": 48000,
     "refAudio": "myvoice/narrator_ref.wav",
     "refText": "<exact spoken Thai transcript of narrator_ref.wav>",
     "cfgValue": 2.0,
     "inferenceTimesteps": 10,
     "pauseBetweenSentencesSec": 0.30,
     "pauseBetweenParagraphsSec": 0.55,
     "targetLufs": -14,
     "maxCharsPerChunk": 160
   }
   ```

---

## Standard Workflow (Long-Form Stories & Shorts)

### 1. Lock Thai Pronunciation First (Mandatory)
Always run `prepare-tts-script.mjs` before synthesizing voiceover so Pali/Sanskrit names, archaic vowels (`ฤ/ฤๅ`), and abbreviations are read 100% consistently:
```powershell
node scripts\prepare-tts-script.mjs --in stories\<slug>\script\<slug>_script.txt --dict stories\<slug>\pronunciation.json --out stories\<slug>\script\<slug>_tts.txt --audit
```

### 2. Quote Cost & Duration First (`--dry-run` Voice-First Gate)
```powershell
node scripts\generate-voice-voxcpm2.mjs --project stories\<slug> --dry-run
```
Always show the user the chunk count, estimated audio length, estimated GPU minutes, and estimated THB cost before provisioning a RunPod GPU pod.

### 3. Generate Long-Form Master Audio + 300s Chunks
```powershell
node scripts\generate-voice-voxcpm2.mjs --project stories\<slug>
```
Produces:
- `stories\<slug>\audio\<slug>_full.m4a` (`48 kHz`, `-14 LUFS`, `192k AAC`)
- `stories\<slug>\audio\chunks\part01.m4a` .. `partNN.m4a` (`300s` segments ready for Step 1 Whisper transcription!)
- `stories\<slug>\audio\voice-report.json`

### 4. Generate Dedicated `9:16` Short Voiceover (`--short short01`)
```powershell
node scripts\generate-voice-voxcpm2.mjs --project stories\<slug> --in stories\<slug>\script\<slug>_short01_tts.txt --short short01
```
Produces `stories\<slug>\audio\chunks\short01.m4a` (`48 kHz`, `-14 LUFS`, ready for Short visual production!).

---

## Technical Guardrails
- **PyPI `voxcpm` API:** Always pass `load_denoiser=False, optimize=False` (avoids ModelScope slowdowns and `torch.compile` crashes) and **do NOT pass `seed=...`** (not accepted by PyPI `voxcpm._generate()`).
- **Ultimate Cloning:** Always pass `prompt_wav_path`, `prompt_text`, AND `reference_wav_path` together for highest vocal fidelity.
- **Chunk Sizing:** Keep chunks `<= 160` Thai chars with `0.30s` sentence pauses and `0.55s` paragraph pauses so long stories never drift or speed up.
- **Auto 2-Worker + Multi-GPU Parallelism (`--workers <auto|1|2|3>`, `--gpus <auto|1|2|3|4>`):** Automatically runs `2` parallel `multiprocessing` (`spawn`) VoxCPM2 workers per `>= 19 GB` VRAM GPU (`RTX 4090`, `RTX 3090`, `RTX 4000 Ada`, `RTX A4500`, `L4`) with TF32 enabled, dynamic queue work-stealing, atomic chunk writes, and graceful CUDA OOM yield fallback. `--gpus auto` cascades `4 -> 3 -> 2 -> 1` GPUs for `>= 60 min` stories (up to 8 parallel workers, ~13–18 min total for only ~1–3 THB extra) and `2 -> 1` GPUs for `30–59 min` stories.
- **Zero-Cost Built-In Exact Transcripts:** `generate-voice-voxcpm2.mjs` emits `transcripts/parts_compact/part01..NN.txt` and `audio/durations.json` directly from exact synthesized chunk timestamps + canonical Thai spelling (`0s`, `0 THB` — no Whisper pass required for VoxCPM2-voiced stories!). For pre-recorded external audio, use `node scripts\transcribe-runpod.mjs --project stories\<slug>` (RunPod GPU `openai-whisper:turbo` multi-worker, ~2–3 min / < 1 THB).
- **RunPod Boot Failover:** `generate-voice-voxcpm2.mjs` runs `verifyPodContainerBooted` (90s check on `source=system` logs) to immediately terminate and skip broken Community Docker hosts (`OCI runtime create failed`) and enforce `terminateOnExit=true` + `DELETE /pods/<id>` cleanup.
