import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const ffmpeg = process.env.DEMO_FFMPEG ?? 'ffmpeg';
const ffprobe = process.env.DEMO_FFPROBE ??
  (ffmpeg.includes('/') ? join(dirname(ffmpeg), 'ffprobe') : 'ffprobe');
const recording = join(directory, 'recording.webm');
const narration = join(directory, 'narration.mp3');
const captions = join(directory, 'captions.srt');
const sceneLengths = [20, 35, 35, 40, 40, 25, 25, 20];
const stills = [
  { path: join(directory, 'artifacts', 'frame-08-refund-verified.png'), duration: 6 },
  { path: join(directory, 'artifacts', 'frame-09-503-recovered.png'), duration: 5 },
  { path: join(directory, 'artifacts', 'frame-10-500-failed.png'), duration: 5 },
  { path: join(directory, 'artifacts', 'frame-11-verification-drift-rollback.png'), duration: 10 },
  { path: join(directory, 'artifacts', 'frame-12-report-export.png'), duration: 1 },
  { path: join(directory, 'artifacts', 'frame-13-audit-entry.png'), duration: 11 },
  { path: join(directory, 'artifacts', 'frame-14-closing.png'), duration: 20 },
];
const scenes = [
  [{ kind: 'recording', start: 8, end: 30, speed: 1.1 }],
  [{ kind: 'recording', start: 30, end: 65, speed: 1 }],
  [{ kind: 'recording', start: 66, end: 104, speed: 38 / 35 }],
  [{ kind: 'recording', start: 104, end: 138 }, { kind: 'still', index: 0 }],
  [
    { kind: 'recording', start: 138, end: 158 },
    { kind: 'still', index: 1 },
    { kind: 'still', index: 2 },
    { kind: 'still', index: 3 },
  ],
  [{ kind: 'recording', start: 270, end: 294 }, { kind: 'still', index: 4 }],
  [{ kind: 'recording', start: 294, end: 308 }, { kind: 'still', index: 5 }],
  [{ kind: 'still', index: 6 }],
];
const output1080 = join(directory, 'demo.mp4');
const output720 = join(directory, 'demo-720p.mp4');
const framesDirectory = join(directory, 'frames');

for (const requiredFile of [recording, captions, ...stills.map((still) => still.path)]) {
  if (!existsSync(requiredFile)) throw new Error(`Missing ${requiredFile}; run npm run demo:record first.`);
}

const tts = spawnSync(process.execPath, [join(directory, 'generate-narration.mjs')], {
  cwd: resolve(directory, '..'),
  stdio: 'inherit',
  env: process.env,
});
if (tts.error || tts.status !== 0) {
  throw new Error(`Could not create voice narration (${tts.error?.message ?? `exit ${tts.status}`}).`);
}

const escapesFilterPath = (path) => resolve(path).replaceAll('\\', '\\\\').replaceAll(':', '\\:').replaceAll("'", "\\'");
const subtitleFilter = `subtitles='${escapesFilterPath(captions)}':force_style='FontName=DejaVu Sans,FontSize=23,PrimaryColour=&H00FFFFFF,OutlineColour=&HCC071019,BorderStyle=1,Outline=2,Shadow=1,MarginV=34,Alignment=2'`;
const encode = (output, scale, crf, maxRate) => {
  const sourceProbe = spawnSync(ffprobe, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', recording,
  ], { encoding: 'utf8' });
  if (sourceProbe.error || sourceProbe.status !== 0) throw new Error(`Could not probe recording: ${sourceProbe.stderr}`);
  const sourceDuration = Number(sourceProbe.stdout.trim());
  if (!Number.isFinite(sourceDuration) || sourceDuration < 300) throw new Error(`Raw recording is too short: ${sourceDuration}s`);
  const videoFilter = `[0:v]setpts=PTS*${sourceDuration}/240,fps=30,${scale ? `${scale},` : ''}${subtitleFilter},format=yuv420p[v]`;
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-y', '-i', recording, '-i', narration,
    '-filter_complex', `${videoFilter};[1:a]volume=1.8,loudnorm=I=-14:TP=-1.5:LRA=11,apad,atrim=duration=240,afade=t=out:st=237:d=3[a]`,
    '-map', '[v]', '-map', '[a]', '-t', '240',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf),
    '-maxrate', maxRate, '-bufsize', '8M',
    '-profile:v', 'high', '-level:v', '4.1',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-movflags', '+faststart',
    output,
  ], { encoding: 'utf8', stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw new Error(`ffmpeg failed for ${output}: ${result.error?.message ?? `exit ${result.status}`}`);
  }
};

encode(output1080, undefined, 23, '3200k');
encode(output720, 'scale=1280:720:flags=lanczos', 25, '1800k');

const probe = spawnSync(ffprobe, [
  '-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_name,width,height,r_frame_rate',
  '-of', 'json', output1080,
], { encoding: 'utf8' });
if (probe.error || probe.status !== 0) {
  throw new Error(`Could not validate output video: ${probe.error?.message ?? probe.stderr}`);
}
const metadata = JSON.parse(probe.stdout);
const video = metadata.streams.find((stream) => stream.codec_name === 'h264');
if (!video || video.width !== 1920 || video.height !== 1080 || video.r_frame_rate !== '30/1') {
  throw new Error(`Unexpected final video format: ${JSON.stringify(metadata.streams)}.`);
}
if (Number(metadata.format.duration) < 235 || Number(metadata.format.duration) > 245) {
  throw new Error(`Final video duration is ${metadata.format.duration}s; expected 3:55–4:05.`);
}
const sourceProbe = spawnSync(ffprobe, [
  '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', recording,
], { encoding: 'utf8' });
if (sourceProbe.error || sourceProbe.status !== 0 || Number(sourceProbe.stdout.trim()) < 308) {
  throw new Error(`Raw recording is too short for the captured scene edits: ${sourceProbe.stderr || sourceProbe.stdout}.`);
}
const bytes = statSync(output1080).size;
if (bytes >= 100 * 1024 * 1024) {
  throw new Error(`1080p video is ${bytes} bytes, above the 100 MB deliverable limit.`);
}

mkdirSync(framesDirectory, { recursive: true });
for (const oldFrame of readdirSync(framesDirectory).filter((file) => /^qa-\d{2}\.png$/.test(file))) {
  unlinkSync(join(framesDirectory, oldFrame));
}
for (let index = 0; index < 8; index += 1) {
  const timestamp = (Number(metadata.format.duration) * (index + 0.5)) / 8;
  const frame = join(framesDirectory, `qa-${String(index + 1).padStart(2, '0')}.png`);
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', '-ss', timestamp.toFixed(3),
    '-i', output1080, '-frames:v', '1', '-update', '1', frame,
  ], { stdio: 'inherit' });
  if (result.error || result.status !== 0 || !existsSync(frame)) {
    throw new Error(`Could not extract QA frame ${index + 1}.`);
  }
}

const report = {
  durationSeconds: Number(metadata.format.duration),
  sourceRecordingSeconds: Number(sourceProbe.stdout.trim()),
  resolution: `${video.width}x${video.height}`,
  frameRate: video.r_frame_rate,
  sizeBytes: bytes,
  sizeMegabytes: Number((bytes / 1024 / 1024).toFixed(2)),
  fallback720SizeBytes: statSync(output720).size,
  audio: 'Edge TTS narration, loudness-normalized to -14 LUFS; no background music.',
  captionsBurnedIn: true,
  qaFrames: 8,
  expectations: [
    'No visible browser/API errors',
    'No blank or cut-off screens',
    'No unexpected exposure of secrets',
    'Seeded demo roles/data and limits disclosed',
  ],
};
writeFileSync(join(directory, 'video-report.json'), `${JSON.stringify(report, null, 2)}\n`);
if (process.env.DEMO_KEEP_RAW !== '1') unlinkSync(recording);
console.log(`Finished ${output1080} (${report.sizeMegabytes} MB, ${report.durationSeconds.toFixed(1)}s).`);
console.log(`720p fallback: ${output720}`);
