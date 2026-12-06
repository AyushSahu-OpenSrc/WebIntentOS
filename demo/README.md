# WebIntentOS Demo Video

This directory contains a reproducible browser recording, an honest voiceover script, captions, and the edited video deliverables.

## Record and render

Requirements: Node.js 22+, npm dependencies, Google Chrome or Chromium, `ffmpeg`/`ffprobe`, and Python 3 plus `edge-tts` for generated narration. On a headless Linux machine, run the browser in a virtual display such as `xvfb-run`.

```sh
npm install
python3 -m pip install edge-tts
npm run demo
```

On externally managed Linux Python distributions, use a virtual environment:

```sh
python3 -m venv .venv-demo
. .venv-demo/bin/activate
python -m pip install edge-tts
npm run demo
```

`npm run demo` starts the local full-stack app, waits for its health endpoint, records the 1920×1080 Chromium walkthrough, creates narration from `narration.md`, burns in `captions.srt`, and exports `demo.mp4` plus `demo-720p.mp4`. Set `DEMO_BASE_URL` to use a reachable app instead; use a fresh demo deployment because the recording resets demo data. The live Render app may apply its own origin/cookie policies; local recording is the reliable path.

Optional environment settings:

- `DEMO_BASE_URL` — defaults to `http://127.0.0.1:5173`.
- `DEMO_VIDEO_VOICE` — Edge TTS voice; default `en-IN-NeerjaNeural`.
- `DEMO_FFMPEG` — path to ffmpeg if it is not on `PATH`.
- `DEMO_FFPROBE` — path to ffprobe if it is not beside ffmpeg or on `PATH`.
- `EDGE_TTS_PYTHONPATH` — optional path if `edge-tts` is installed in a custom Python target directory.
- `DEMO_KEEP_RAW=1` — keep the intermediate browser recording.

The recording script intentionally uses accessible labels and `data-testid` selectors for key controls. See `record-demo.mjs` for the complete selector list and scene assertions. `narration.md` documents the exact demo limitations shown onscreen: seeded roles/data, rule-based interpretation, application-level approval, and a tamper-evident—not immutable—demo audit chain.

The fault scene distinguishes failure from rollback: a persistent 500 on the first operation stops before a mutation, so there is no state to roll back. The demo then shows rollback using verification drift after an earlier successful payment flag. This is the tested saga-recovery path.

The UI-only test IDs added for recording are `nav-{overview,catalog,payments,reports,audit}`, `quick-login-{admin,finance_lead,ops_analyst,viewer}`, `intent-input`, `plan-workflow`, `run-workflow`, `scenario-{catalog,clarify,forensics,rbac-gate,report,sha-256}`, `role-switcher`, `demo-controls-toggle`, `chaos-mode`, `reset-demo-data`, `catalog-filter-{all,networking,compute,security,analytics,storage}`, `report-period-{last_month,this_month,last_7_days,all_time}`, `export-csv`, and `verify-audit-chain`.

## Deliverables

- `demo.mp4` — 1080p H.264, 30 fps, narration mixed to approximately −14 LUFS.
- `demo-720p.mp4` — 720p H.264 fallback.
- `captions.srt` — timed captions burned into both exports.
- `narration.md` — the narration recorded in the video.
- `record-demo.mjs` — local, repeatable Playwright recording and QA.
- `frames/` — eight sampled frames used for visual review.
