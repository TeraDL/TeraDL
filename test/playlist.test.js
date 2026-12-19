'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const downloader = require('../src/downloader');
const { spawnSync } = require('node:child_process');

test('the installed entry point runs the CLI', () => {
  const result = spawnSync(process.execPath, [require.resolve('../bin/teradl')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout + result.stderr, /Usage: teradl/);
});

test('each transport stream is fetched once, in numeric order, starting at byte zero', async () => {
  const get = axios.get;
  const download = downloader.downloadAndCombineTS;
  const base = 'https://example.org/';
  const uri = (profile, n, range) =>
    base + 'clip_' + profile + '_' + n + '_ts/hash?token=x%2By&range=' + range + '&size=99';
  let calls = 0;
  let urls;
  try {
    downloader.downloadAndCombineTS = async list => { urls = list; };
    delete require.cache[require.resolve('../src/playlist')];
    const { listSegmentUrlsUntilRepeat, updateRangeInUrl } = require('../src/playlist');
    for (const profile of [1074, 1138]) {
      calls = 0;
      const parts = [uri(profile, 10, '0-98'), uri(profile, 2, '0-40'), uri(profile, 2, '41-98')];
      axios.get = async () => {
        calls++;
        return { data: '#EXTM3U\n' + parts.map(url => '#EXTINF:10,\n' + url + '\n').join('') };
      };
      await listSegmentUrlsUntilRepeat(base + 'index.m3u8', 2, 4, 'test.mp4');
      assert.equal(calls, 2);
      assert.deepEqual(urls, [2, 10].map(n => uri(profile, n, '0-9999999999')));
    }
    const first = uri(1074, 1, '0-40');
    const other = first.replace('clip_', 'second_');
    const ranges = [first, uri(1074, 1, '41-98'), other, other.replace('0-40', '41-98')];
    calls = 0;
    axios.get = async () => {
      calls++;
      return { data: '#EXTM3U\n' + ranges.map(url => '#EXTINF:10,\n' + url).join('\n') + '\n' };
    };
    await listSegmentUrlsUntilRepeat(base + 'index.m3u8', 2, 4, 'test.mp4');
    assert.equal(calls, 2);
    assert.deepEqual(urls, [first, other].map(url => url.replace('0-40', '0-9999999999')));
    assert.equal(updateRangeInUrl(base + 'clip.ts?token=abc'), base + 'clip.ts?token=abc');
  } finally {
    axios.get = get;
    downloader.downloadAndCombineTS = download;
    delete require.cache[require.resolve('../src/playlist')];
  }
});
