'use strict';

const fetch = require('node-fetch');
const ffmpeg = require('fluent-ffmpeg');
const fsSync = require('fs');
const path = require('path');
const { FFMPEG_PATH } = require('./config');

ffmpeg.setFfmpegPath(FFMPEG_PATH);

// Download and combine TS segment files from an array of URLs into a
// single output file (via ffmpeg concat + stream copy).
async function downloadAndCombineTS(urls, outputFile) {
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
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Failed to fetch: ${response.statusText}`);
        const totalSize = Number(response.headers.get('content-length')) || 0;
        let downloaded = 0;
        let lastPercent = 0;

        await new Promise((resolve, reject) => {
          const fileStream = fsSync.createWriteStream(inputFile);
          response.body.on('data', chunk => {
            downloaded += chunk.length;
            if (totalSize > 0) {
              const percent = Math.min(100, Math.floor((downloaded / totalSize) * 100));
              if (percent - lastPercent >= 10 || percent === 100) {
                lastPercent = percent;
                updateProgress(i, percent);
              }
            }
          });
          response.body.on('end', () => {
            updateProgress(i, 100);
            resolve();
          });
          response.body.on('error', err => {
            updateProgress(i, 0);
            reject(err);
          });
          response.body.pipe(fileStream);
        });

        tsFiles[i] = inputFile;
      } catch (err) {
        updateProgress(i, 0);
        console.error(`\nError downloading segment ${i + 1}:`, err);
      }
    })
  );

  process.stdout.write(`\nAll segments downloaded (${tsFiles.filter(Boolean).length}/${total}).\n`);

  if (tsFiles.length === 0) {
    console.log('No files to combine.');
    return;
  }

  const concatList = tsFiles.map(f => `file '${f}'`).join('\n');
  fsSync.writeFileSync('concat_list.txt', concatList);

  const outDir = path.dirname(outputFile);
  if (outDir && outDir !== '.' && !fsSync.existsSync(outDir)) {
    fsSync.mkdirSync(outDir, { recursive: true });
  }

  await new Promise((resolve, reject) => {
    ffmpeg()
      .input('concat_list.txt')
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

          tsFiles.forEach(f => fsSync.unlinkSync(f));
          fsSync.unlinkSync('concat_list.txt');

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
