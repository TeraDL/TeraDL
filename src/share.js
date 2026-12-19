'use strict';

const axios = require('axios');

// Keep API calls on the public share site, never on a user-supplied host.
const site = 'https://www.1024tera.com';
const api = axios.create({
  baseURL: site,
  timeout: 10000,
  maxContentLength: 8 * 1024 * 1024,
  params: { app_id: 250528, web: 1, channel: 'dubox', clienttype: 0 }
});

function shareKey(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    !/^(www\.)?(terabox\.com|terabox\.app|teraboxapp\.com|1024tera\.com|1024terabox\.com)$/.test(url.hostname)
  ) {
    throw new Error('Expected an HTTPS TeraBox share link.');
  }
  const key = url.searchParams.get('surl') || url.pathname.match(/^\/s\/1([\w-]+)\/?$/)?.[1];
  if (!key || !/^[\w-]{8,80}$/.test(key)) throw new Error('Missing or invalid share code.');
  return key;
}

const isDir = (file) => Number(file.isdir) === 1;
const isVideo = (file) =>
  !isDir(file) &&
  !Number(file.play_forbid) &&
  (Number(file.category) === 1 || /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(file.server_filename));

// Preserve integer IDs even when the API alternates between numbers and strings.
async function list(key, folder, signal, client = api) {
  const files = new Map();
  const seen = new Set();
  const location = folder ? { dir: folder.path } : { root: 1 };
  for (let page = 1; ; page++) {
    const { data } = await client.get('/share/list', {
      params: { shorturl: key, page, num: 100, ...location },
      signal
    });
    if (Number(data.errno) !== 0 || !Array.isArray(data.list)) {
      throw new Error('Cannot list this public share.');
    }
    const before = seen.size;
    for (const file of data.list) {
      seen.add(String(file.fs_id));
      if (!file.fs_id || !file.server_filename || !(isDir(file) || isVideo(file))) continue;
      if (isVideo(file) && !(Number(file.duration) > 0) && data.uk && data.share_id) {
        file.mediaParams = {
          uk: data.uk,
          shareid: data.share_id,
          fid: file.fs_id,
          timestamp: data.server_time
        };
      }
      files.set(String(file.fs_id), file);
    }
    if (data.list.length < 100 || seen.size === before) break;
  }
  // A single visible video may share its folder with hidden non-video entries.
  for (const file of files.values()) file.direct = !folder && seen.size === 1 && !isDir(file);
  return [...files.values()].sort(
    (a, b) =>
      Number(isDir(b)) - Number(isDir(a)) ||
      a.server_filename.localeCompare(b.server_filename, 'en', { numeric: true })
  );
}

async function loadDurations(rows, refresh, signal, client = api) {
  const pending = rows.filter((file) => file.mediaParams);
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < pending.length) {
      const file = pending[next++];
      try {
        const { data } = await client.get('/share/mediameta', { params: file.mediaParams, signal });
        if (Number(data.errno) === 0 && Number.isFinite(+data.duration) && +data.duration > 0) {
          file.duration = Number(data.duration);
        }
      } catch {
        // Missing metadata must not prevent selection.
      }
      if (signal.aborted) return;
      delete file.mediaParams;
      refresh();
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, pending.length) }, worker));
}

module.exports = { site, shareKey, list, isDir, loadDurations };
