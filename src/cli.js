'use strict';

const { logMessage } = require('./logger');
const { fetchInitialVideoUrl } = require('./browser');
const { resolveOutputFile } = require('./filename');
const { listSegmentUrlsUntilRepeat } = require('./playlist');
const { DEFAULT_REPEAT_COUNT, DEFAULT_MAX_ATTEMPTS } = require('./config');

function parseArgs(rawArgs) {
  let pageUrl = null;
  let outputArg = null;
  let id = null;
  let pick = false;
  let check = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--pick') {
      pick = true;
    } else if (arg === '--check') {
      check = true;
    } else if (arg === '-o' || arg === '--output') {
      outputArg = rawArgs[i + 1];
      i++;
    } else if (!pageUrl) {
      pageUrl = arg;
    } else if (id === null) {
      id = arg;
    }
  }

  return { pageUrl, outputArg, pick, check, id: id || Date.now().toString() };
}

async function run(rawArgs) {
  const { pageUrl, outputArg, pick, check, id } = parseArgs(rawArgs);

  if (!pageUrl) {
    logMessage('❌ No URL provided.', 'error');
    logMessage('Usage: teradl <terabox_video_url> [-o <output.mp4|directory>] [--pick [--check]] [id]', 'info');
    process.exitCode = 1;
    return;
  }

  if (pick || check) {
    try {
      if (!pick) throw new Error('Use --check with --pick.');
      const { runPicker } = require('./batch');
      await runPicker(pageUrl, outputArg, check);
    } catch (error) {
      logMessage(error.message, 'error');
      process.exitCode = 1;
    }
    return;
  }

  logMessage(`Using URL from command: ${pageUrl} (id: ${id})`, 'info');
  if (outputArg) {
    logMessage(`Explicit output target: ${outputArg}`, 'info');
  }

  try {
    const { url: m3u8Url, title: pageTitle } = await fetchInitialVideoUrl(pageUrl);
    if (!m3u8Url) {
      logMessage('Failed to fetch M3U8 URL. Please check the page URL.', 'error');
      process.exitCode = 1;
      return;
    }

    const outputFile = resolveOutputFile(outputArg, pageTitle);
    logMessage(`Output file: ${outputFile}`, 'info');

    await listSegmentUrlsUntilRepeat(m3u8Url, DEFAULT_REPEAT_COUNT, DEFAULT_MAX_ATTEMPTS, outputFile);
  } catch (error) {
    logMessage(`Script failed: ${error.message}`, 'error');
    process.exitCode = 1;
  }
}



module.exports = { run, parseArgs };
