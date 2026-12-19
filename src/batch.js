'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { site, list, shareKey } = require('./share');
const { menu, name, metadata } = require('./picker');
const { listSegmentUrlsUntilRepeat } = require('./playlist');
const { DEFAULT_REPEAT_COUNT, DEFAULT_MAX_ATTEMPTS, FFMPEG_PATH } = require('./config');

function matchesFile(request, file) {
  const url = new URL(request.url());
  const params = url.searchParams;
  return (
    url.origin === site &&
    url.pathname === '/share/streaming' &&
    params.get('fid') === String(file.fs_id) &&
    ['M3U8_SUBTITLE_SRT', 'M3U8_FLV_264_480'].includes(params.get('type'))
  );
}

// Each selection gets a fresh page. The player can request a different video
// on load, so a matching filename alone is insufficient.
async function findStream(browser, key, { file, folders, direct }) {
  const page = await browser.newPage();
  try {
    await page.route('**/*', (route) => {
      const request = route.request();
      return request.resourceType() === 'media' || new URL(request.url()).pathname === '/share/streaming'
        ? route.abort()
        : route.continue();
    });
    let matched;
    page.on('request', (request) => {
      if (matchesFile(request, file)) matched = request;
    });
    await page.goto(site + '/sharing/link?surl=' + key, { waitUntil: 'domcontentloaded' });
    if (!direct) {
      const entries = [...folders, file];
      for (const [i, entry] of entries.entries()) {
        const label = page.getByText(entry.server_filename, { exact: true });
        const row = page.locator('.left .file-item-name').and(label).first();
        // The parent listing may contain another match for the next filename.
        const old = i < folders.length ? await row.elementHandle({ timeout: 15000 }) : null;
        await row.dblclick({ timeout: 15000 });
        if (old) await old.waitForElementState('hidden', { timeout: 15000 });
      }
    }
    const request =
      matched || (await page.waitForRequest((req) => matchesFile(req, file), { timeout: 20000 }));
    return request.url().replace('type=M3U8_SUBTITLE_SRT', 'type=M3U8_FLV_264_480');
  } finally {
    await page.close();
  }
}

const run = promisify(execFile);
const sibling = path.join(
  path.dirname(FFMPEG_PATH),
  process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
);
const probePath = path.isAbsolute(FFMPEG_PATH) && fs.existsSync(sibling) ? sibling : 'ffprobe';

async function checkTools(execute = run) {
  for (const command of [FFMPEG_PATH, probePath]) {
    try {
      await execute(command, ['-version'], { timeout: 5000 });
    } catch {
      throw new Error('Cannot run ' + command + '. Install ffmpeg and ffprobe before downloading.');
    }
  }
}

async function saveVideo(url, file, directory, index, download = listSegmentUrlsUntilRepeat, execute = run) {
  fs.mkdirSync(directory, { recursive: true });
  const dir = fs.mkdtempSync(path.join(directory, '.teradl-'));
  const temp = path.join(dir, 'video.mp4');
  try {
    await download(url, DEFAULT_REPEAT_COUNT, DEFAULT_MAX_ATTEMPTS, temp, { maxEmptyPolls: 3 });
    const { stdout } = await execute(probePath, [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=duration:format=duration',
      '-of',
      'json',
      temp
    ]);
    const { streams, format } = JSON.parse(stdout);
    const video = streams?.[0];
    const duration = Number(video?.duration) || Number(format?.duration);
    const expected = Number(file.duration);
    const tolerance = Math.max(3, expected * 0.005);
    if (!video || !(duration > 0) || (expected > 0 && Math.abs(duration - expected) > tolerance)) {
      throw new Error('Incomplete or repeated video. Check the stream duration.');
    }
    const output = path.join(directory, 'terabox-' + Date.now() + '-' + process.pid + '-' + index + '.mp4');
    fs.copyFileSync(temp, output, fs.constants.COPYFILE_EXCL);
    return output;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function runPicker(pageUrl, outputArg, check) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.TERM === 'dumb') {
    throw new Error('--pick requires an interactive terminal.');
  }
  const key = shareKey(pageUrl);
  const directory = path.resolve(outputArg || '.');
  if (
    outputArg &&
    (fs.existsSync(directory) ? !fs.statSync(directory).isDirectory() : /\.mp4$/i.test(directory))
  ) {
    throw new Error('Use an output directory with --pick.');
  }
  if (!check) await checkTools();
  const root = await list(key);
  if (!root.length) throw new Error('No playable videos or folders in this share.');
  const chosen = await menu(key, root, check);
  if (!chosen.length) return;
  const browser = await chromium.launch();
  let failures = 0;
  try {
    for (const [index, item] of chosen.entries()) {
      console.log(
        '[' + (index + 1) + '/' + chosen.length + '] ' + metadata(item.file) + '  ' + name(item.file)
      );
      try {
        const url = await findStream(browser, key, item);
        if (check) console.log('Matched player request for file ' + item.file.fs_id);
        else console.log('Saved ' + (await saveVideo(url, item.file, directory, index + 1)));
      } catch (error) {
        failures++;
        console.error(error.message.split('\n')[0].replace(/https?:\S+/g, '[URL]'));
      }
    }
  } finally {
    await browser.close();
  }
  if (failures) throw new Error(failures + ' selection(s) failed.');
}

module.exports = { runPicker, matchesFile, findStream, saveVideo, checkTools };
