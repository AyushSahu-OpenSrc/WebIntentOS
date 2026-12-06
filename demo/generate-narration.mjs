import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(directory, 'narration.md'), 'utf8');
const output = join(directory, 'narration.mp3');
const voice = process.env.DEMO_VIDEO_VOICE ?? 'en-IN-NeerjaNeural';
const ffmpeg = process.env.DEMO_FFMPEG ?? 'ffmpeg';
const ffprobe = process.env.DEMO_FFPROBE ??
  (ffmpeg.includes('/') ? join(dirname(ffmpeg), 'ffprobe') : 'ffprobe');
const sceneLengths = [20, 35, 35, 40, 40, 25, 25, 20];
const scenes = script.split(/^## /m).slice(1).map((scene) =>
  scene.split('\n').slice(1).join(' ').replace(/\s+/g, ' ').trim()
);
const pythonPath = [
  process.env.EDGE_TTS_PYTHONPATH,
  '/tmp/webintentos-tools/edge-tts',
  process.env.PYTHONPATH,
].filter(Boolean).join(':');

if (scenes.length !== sceneLengths.length) {
  throw new Error(`Expected ${sceneLengths.length} narration sections; found ${scenes.length}.`);
}

const voiceDirectory = join(directory, 'voice');
mkdirSync(voiceDirectory, { recursive: true });
const sceneFiles = [];
for (const [index, text] of scenes.entries()) {
  const sceneFile = join(voiceDirectory, `scene-${String(index + 1).padStart(2, '0')}.mp3`);
  const result = spawnSync('python3', [
    '-m',
    'edge_tts',
    '--voice',
    voice,
    '--rate=+3%',
    '--text',
    text,
    '--write-media',
    sceneFile,
  ], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONPATH: pythonPath },
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? `edge-tts exited with status ${result.status}.`;
    throw new Error(`Scene ${index + 1} narration failed: ${reason}. Install edge-tts (see demo/README.md) or set EDGE_TTS_PYTHONPATH.`);
  }
  const probe = spawnSync(ffprobe, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', sceneFile,
  ], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) {
    throw new Error(`Could not inspect narration duration for scene ${index + 1}.`);
  }
  const duration = Number(probe.stdout.trim());
  if (!Number.isFinite(duration) || duration > sceneLengths[index] - 0.15) {
    throw new Error(`Scene ${index + 1} narration takes ${duration.toFixed(1)} seconds; it must fit its ${sceneLengths[index]} second scene. Shorten the lines or increase the TTS rate.`);
  }
  console.log(`Scene ${index + 1}: ${duration.toFixed(1)}s voice in ${sceneLengths[index]}s scene.`);
  sceneFiles.push(sceneFile);
}

const filters = sceneFiles.map((_, index) =>
  `[${index}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${sceneLengths[index]}[scene${index}]`
).join(';');
const concatInputs = sceneFiles.map((_, index) => `[scene${index}]`).join('');
const combined = spawnSync(ffmpeg, [
  '-hide_banner', '-y',
  ...sceneFiles.flatMap((file) => ['-i', file]),
  '-filter_complex', `${filters};${concatInputs}concat=n=${sceneFiles.length}:v=0:a=1[narration]`,
  '-map', '[narration]', '-c:a', 'libmp3lame', '-b:a', '192k',
  '-ar', '48000', output,
], { encoding: 'utf8', stdio: 'inherit' });
if (combined.error || combined.status !== 0) {
  throw new Error(`Could not assemble scene-timed narration: ${combined.error?.message ?? `ffmpeg exit ${combined.status}`}.`);
}

console.log(`Generated scene-timed narration at ${output} with ${voice}.`);
