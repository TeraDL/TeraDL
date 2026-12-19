'use strict';

const { pipeline } = require('stream/promises');
const fetch = require('node-fetch');
const ffmpeg = require('fluent-ffmpeg');
const fsSync = require('fs');
const path = require('path');
const { FFMPEG_PATH } = require('./config');

ffmpeg.setFfmpegPath(FFMPEG_PATH);

// Download and combine TS segment files from an array of URLs into a
// single output file (via ffmpeg concat + stream copy).
async function downloadAndCombineTS(urls, outputFile) {
  const destination = path.dirname(outputFile);
  fsSync.mkdirSync(destination, { recursive: true });
  const dir = fsSync.mkdtempSync(path.join(destination, '.teradl-segments-'));
  try {
    await combine(urls, outputFile, dir);
  } finally {
    fsSync.rmSync(dir, { recursive: true, force: true });
  }
}

async function combine(urls, outputFile, dir) {
  const tsFiles = [];
  const total = urls.length;
  const progress = Array(total).fill('[__________]');

  process.stdout.write('\n');
  for (let i = 0; i < total; i++) {
    process.stdout.write(`Segment ${i + 1}: ${progress[i]}\n`);
  }

  function updateProgress(index, percent) {
    const filled = Math.floor(percent / 10);
    const bar = `[${'='.repeat(filled)}${'_'.repeat(10 - filled)}]`;
    progress[index] = bar;
    process.stdout.write(`\x1b[${total - index}A`);
    process.stdout.write(`Segment ${index + 1}: ${bar} ${percent}%   \n`);
    process.stdout.write(`\x1b[${total - index - 1}B`);
  }

  await Promise.all(
    urls.map(async (url, i) => {
      const inputFile = `downloaded_${i}.ts`;
      try {
        const response = await fetch(url, { timeout: 60000 });
        if (!response.ok) throw new Error(`Failed to fetch: ${response.statusText}`);
        const totalSize = Number(response.headers.get('content-length')) || 0;
        let downloaded = 0;
        let lastPercent = 0;

        response.body.on('data', chunk => {
          downloaded += chunk.length;
          if (totalSize > 0) {
            const percent = Math.min(100, Math.floor((downloaded / totalSize) * 100));
            if (percent - lastPercent >= 10) {
              lastPercent = percent;
              updateProgress(i, percent);
            }
          }
        });
        await pipeline(response.body, fsSync.createWriteStream(path.join(dir, inputFile)));
        updateProgress(i, 100);
        tsFiles[i] = inputFile;
      } catch (err) {
        updateProgress(i, 0);
        console.error(`\nError downloading segment ${i + 1}:`, err);
      }
    })
  );

  if (!total || tsFiles.filter(Boolean).length !== total) {
    throw new Error('Missing video segments.');
  }
  process.stdout.write(`\nAll segments downloaded (${total}/${total}).\n`);

  const concatList = tsFiles.map(f => `file '${f}'`).join('\n');
  const manifest = path.join(dir, 'concat_list.txt');
  fsSync.writeFileSync(manifest, concatList);

  await new Promise((resolve, reject) => {
    ffmpeg()
      .input(manifest)
      .inputOptions(['-f', 'concat', '-safe', '0'])
      .outputOptions('-c copy')
      .on('end', () => {
        console.log(`✅ Combined video saved as ${outputFile}`);

        ffmpeg.ffprobe(outputFile, (err, metadata) => {
          if (err) {
            console.error('❌ Failed to get video metadata:', err.message);
          } else {
            logVideoMetadata(metadata);
          }

          resolve();
        });
      })
      .on('error', (err) => {
        console.error('❌ FFmpeg error:', err.message);
        reject(err);
      })
      .save(outputFile);
  });
}

function logVideoMetadata(metadata) {
  console.log('🎥 Video Metadata:');
  if (metadata.format) {
    console.log(`- Format: ${metadata.format.format_long_name}`);
    console.log(`- Duration: ${metadata.format.duration} seconds`);
    console.log(`- Size: ${(metadata.format.size / (1024 * 1024)).toFixed(2)} MB`);
    console.log(`- Bitrate: ${metadata.format.bit_rate} bps`);
  }

  if (metadata.streams && metadata.streams.length) {
    const videoStream = metadata.streams.find(s => s.codec_type === 'video');
    if (videoStream) {
      console.log(`- Codec: ${videoStream.codec_name}`);
      console.log(`- Width: ${videoStream.width}`);
      console.log(`- Height: ${videoStream.height}`);
      const [num, den] = String(videoStream.avg_frame_rate).split('/').map(Number);
      const fps = den ? num / den : num;
      if (Number.isFinite(fps)) {
        console.log(`- FPS: ${fps.toFixed(2)}`);
      }
    }
  }
}

module.exports = { downloadAndCombineTS };
