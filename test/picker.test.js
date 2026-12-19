'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const { once } = require('events');
const { parseArgs } = require('../src/cli');
const { shareKey, list, loadDurations } = require('../src/share');
const { menu, metadata, parseSelection, name } = require('../src/picker');
const { matchesFile } = require('../src/batch');

const folder = { server_filename: 'Folder', fs_id: '11', isdir: '1', path: '/Folder' };
const video = { server_filename: 'demo.mp4', fs_id: '12', isdir: 0, size: 1024 };

test('picker flags preserve output and positional ID', () => {
  for (const args of [
    ['--pick', 'url'],
    ['url', '--pick']
  ]) {
    assert.deepEqual(parseArgs([...args, '42', '-o', 'videos', '--check']), {
      pageUrl: 'url',
      outputArg: 'videos',
      id: '42',
      pick: true,
      check: true
    });
  }
  assert.equal(parseArgs(['url']).pick, false);
  assert.equal(shareKey('https://terabox.com/s/1abcdefgh'), 'abcdefgh');
  assert.equal(shareKey('https://www.1024tera.com/sharing/link?surl=abcdefgh'), 'abcdefgh');
  assert.throws(() => shareKey('https://terabox.com.example.org/s/1abcdefgh'));
});

test('listing paginates past non-videos and fetches missing durations', async () => {
  const client = {
    async get(endpoint, { params }) {
      if (endpoint === '/share/mediameta') {
        assert.equal(params.fid, video.fs_id);
        return { data: { errno: 0, duration: 3723 } };
      }
      assert.equal(params.dir, folder.path);
      const other = Array.from({ length: 100 }, (_, i) => ({ fs_id: i + 100, server_filename: 'image.png' }));
      return {
        data: {
          errno: 0,
          uk: 1,
          share_id: 2,
          list: params.page === 1 ? other : [{ ...video }, { ...video, fs_id: '13', play_forbid: 1 }]
        }
      };
    }
  };
  const rows = await list('abcdefgh', folder, undefined, client);
  assert.equal(rows.length, 1);
  await loadDurations(rows, () => {}, new AbortController().signal, client);
  assert.match(metadata(rows[0]), /File.*1.0 KiB.*01:02:03/);
  assert.match(metadata(folder), /Folder.*n\/a/);
  assert.match(metadata(video, true), /unknown/);
  assert.equal(name({ server_filename: 'x\x1b[2J' }), 'x [2J');
});

test('ranges are unique and invalid ranges fail together', () => {
  assert.deepEqual(parseSelection('1,3-4,1', 4), [0, 2, 3]);
  for (const text of ['0', '2-1', '1,5', 'x']) assert.deepEqual(parseSelection(text, 4), []);
});

async function terminal() {
  const input = new PassThrough();
  input.setRawMode = (on) => {
    input.isRaw = on;
  };
  const out = new PassThrough();
  out.columns = 48;
  out.rows = 15;
  const firstDraw = once(out, 'data');
  const child = { ...video, fs_id: '14' };
  const result = menu('abcdefgh', [folder, video], false, input, out, async () => [child]);
  await firstDraw;
  return { input, out, result };
}

test('marks survive folder changes and only Enter submits', async () => {
  const { input, out, result } = await terminal();
  input.write('\x1b[B \x1b[A\x1b[C');
  await new Promise((resolve) => setImmediate(resolve));
  input.write(' \x1b[D\r');
  const chosen = await result;
  assert.deepEqual(
    chosen.map((item) => item.file.fs_id),
    ['12', '14']
  );
  assert.deepEqual(chosen[1].folders, [folder]);
  assert.equal(input.isRaw, false);
  assert.equal(out.listenerCount('resize'), 0);
});

test('invalid input and cancellation leave no pending downloads', async () => {
  const { input, result } = await terminal();
  input.write('99\r\x1b[B\r q');
  assert.deepEqual(await result, []);
  assert.equal(input.isRaw, false);
});

test('only the selected public player request matches', () => {
  const request = (fid, origin = 'www.1024tera.com') => ({
    url: () => 'https://' + origin + '/share/streaming?type=M3U8_SUBTITLE_SRT&fid=' + fid
  });
  assert.equal(matchesFile(request(12), video), true);
  assert.equal(matchesFile(request(13), video), false);
  assert.equal(matchesFile(request(12, 'example.org'), video), false);
});

test('a sole visible video in a mixed share still needs a player click', async () => {
  const subtitle = { server_filename: 'demo.srt', fs_id: '23' };
  const getRoot = async (files) =>
    list('abcdefgh', undefined, undefined, { get: async () => ({ data: { errno: 0, list: files } }) });
  const [direct] = await getRoot([{ ...video }]);
  const [mixed] = await getRoot([{ ...video }, subtitle]);
  assert.equal(direct.direct, true);
  assert.ok(!mixed.direct);
  const { findStream } = require('../src/batch');
  const clicks = [];
  let handler;
  let closed = false;
  let parentVisible = true;
  const page = {
    route: async () => {},
    on: (_, cb) => {
      handler = cb;
    },
    goto: async () => {},
    getByText: (text) => text,
    locator: () => ({
      and: (label) => ({
        first: () => ({
          elementHandle: async () => ({
            waitForElementState: async (state) => {
              assert.equal(state, 'hidden');
              assert.deepEqual(clicks, [folder.server_filename]);
              await new Promise(resolve => setImmediate(resolve));
              parentVisible = false;
            }
          }),
          dblclick: async () => {
            if (label === video.server_filename) assert.equal(parentVisible, false);
            clicks.push(label);
            if (label === video.server_filename)
              handler({
                url: () => 'https://www.1024tera.com/share/streaming?fid=12&type=M3U8_SUBTITLE_SRT'
              });
          }
        })
      })
    }),
    close: async () => {
      closed = true;
    }
  };
  const url = await findStream({ newPage: async () => page }, 'abcdefgh', {
    file: mixed,
    folders: [folder],
    direct: mixed.direct
  });
  assert.deepEqual(clicks, [folder.server_filename, video.server_filename]);
  assert.match(url, /M3U8_FLV_264_480/);
  assert.ok(closed);
});

test('missing ffprobe is detected before starting a download', async () => {
  const { checkTools } = require('../src/batch');
  await assert.rejects(
    checkTools(async (cmd) => {
      if (cmd.includes('ffprobe')) throw new Error('missing');
    }),
    /Cannot run .*ffprobe/
  );
});

test('only validated downloads survive, with unique names in the destination', async (t) => {
  const fs = require('fs');
  const path = require('path');
  const { saveVideo } = require('../src/batch');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'teradl-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = async (_url, _count, _attempts, temp, options) => {
    assert.equal(options.maxEmptyPolls, 3);
    fs.writeFileSync(temp, 'fixture');
  };
  const probe = async () => ({
    stdout: JSON.stringify({ streams: [{ duration: 'N/A' }], format: { duration: 15 } })
  });
  const file = { ...video, duration: 15 };
  const first = await saveVideo('url', file, dir, 1, write, probe);
  const second = await saveVideo('url', file, dir, 2, write, probe);
  assert.notEqual(first, second);
  assert.equal(fs.readFileSync(first, 'utf8'), 'fixture');
  await assert.rejects(saveVideo('url', { ...file, duration: 30 }, dir, 3, write, probe), /Incomplete/);
  await assert.rejects(
    saveVideo(
      'url',
      file,
      dir,
      4,
      async () => {
        throw new Error('segment failed');
      },
      probe
    ),
    /segment failed/
  );
  assert.equal(fs.readdirSync(dir).length, 2);
});

test('uppercase Q cancels and a redraw error restores the terminal', async () => {
  const first = await terminal();
  first.input.write('Q');
  assert.deepEqual(await first.result, []);
  const second = await terminal();
  second.out.write = () => {
    throw new Error('terminal closed');
  };
  second.out.emit('resize');
  await assert.rejects(second.result, /terminal closed/);
  assert.equal(second.input.isRaw, false);
});

test('three consecutive empty playlists stop a batch item, with a reset after success', async () => {
  const axios = require('axios');
  const { listSegmentUrlsUntilRepeat } = require('../src/playlist');
  const get = axios.get;
  const timer = global.setTimeout;
  let calls = 0;
  try {
    global.setTimeout = (cb) => queueMicrotask(cb);
    axios.get = async () => ({
      data: ++calls === 3 ? '#EXTM3U\n#EXTINF:10,\nhttps://example.org/a.ts\n' : '#EXTM3U\n'
    });
    await assert.rejects(
      listSegmentUrlsUntilRepeat('https://example.org', 8, 10, 'out.mp4', { maxEmptyPolls: 3 }),
      /consecutive/
    );
    assert.equal(calls, 6);
  } finally {
    axios.get = get;
    global.setTimeout = timer;
  }
});
