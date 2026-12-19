'use strict';

const readline = require('readline');
const { list, isDir, loadDurations } = require('./share');

const clean = (s) => String(s).replace(/[\p{Cc}\p{Cf}]/gu, ' ');
const name = (f) => clean(f.server_filename);
function parseSelection(input, count) {
  const ids = new Set();
  for (const part of input.split(/[,\s]+/)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return [];
    const a = +m[1],
      b = +(m[2] || m[1]);
    if (a < 1 || b < a || b > count) return [];
    for (let i = a; i <= b; i++) ids.add(i - 1);
  }
  return [...ids];
}
function sizeText(f) {
  let n = Number(f.size);
  if (f.size == null || f.size === '' || !Number.isFinite(n) || n < 0 || (isDir(f) && n === 0)) return 'n/a';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return (u ? n.toFixed(1) : n) + ' ' + units[u];
}
function modified(f) {
  const d = new Date(Number(f.server_mtime) * 1000);
  if (!(d.getTime() > 0)) return 'n/a';
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-');
}
function durationText(f) {
  if (isDir(f)) return 'n/a';
  const n = Math.floor(Number(f.duration));
  if (!Number.isSafeInteger(n) || n <= 0) return f.mediaParams ? '…' : 'unknown';
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}
function metadata(f, compact = false) {
  const type = isDir(f) ? 'Folder' : 'File  ';
  return (
    type +
    '  ' +
    (compact ? '' : sizeText(f).padStart(10) + '  ' + modified(f).padEnd(10) + '  ') +
    durationText(f).padStart(8)
  );
}
const heading = 'Type          Size  Modified    Duration';
async function menu(key, root, check, input = process.stdin, out = process.stdout, getFiles = list) {
  const clip = (await import('cli-truncate')).default;
  const marked = new Map();
  const view = (files, folder) => ({ folder, rows: files, cursor: 0, top: 0, number: '' });
  const stack = [view(root)];
  let loading, fail;
  function populate() {
    loading?.abort();
    loading = new AbortController();
    loadDurations(current().rows, draw, loading.signal).catch(fail);
  }
  const current = () => stack[stack.length - 1];
  const folders = () => stack.slice(1).map((s) => s.folder);
  let note = '';
  function draw() {
    const v = current(),
      { rows, cursor } = v;
    const width = Math.max(1, (out.columns || 80) - 1),
      height = out.rows || 24;
    const compact = width < 74;
    const count = Math.max(1, height - (compact ? 8 : 7));
    const file = rows[cursor];
    v.top = Math.max(0, Math.min(v.top, cursor));
    if (cursor >= v.top + count) v.top = cursor - count + 1;
    const lines = [];
    function line(s, style = '') {
      const t = clip(s, width);
      lines.push(style ? '\x1b[' + style + 'm' + t + '\x1b[0m' : t);
    }
    line(['Share', ...folders().map(name)].join(' / '), '1');
    line(
      'Selected ' +
        marked.size +
        '  |  ' +
        (file ? cursor + 1 : 0) +
        '/' +
        rows.length +
        '  |  Original sizes',
      '36'
    );
    line('         ' + (compact ? 'Type    Duration' : heading) + '  Name', '1');
    for (let i = v.top; i < Math.min(rows.length, v.top + count); i++) {
      const f = rows[i];
      const check = isDir(f) ? ' > ' : marked.has(String(f.fs_id)) ? '[x]' : '[ ]';
      const label = metadata(f, compact);
      line(
        check + String(i + 1).padStart(4) + '  ' + label + '  ' + name(f),
        i === cursor ? '7' : check === '[x]' ? '32' : ''
      );
    }
    if (!file) line('No videos or subfolders here.');
    if (compact) line(file ? sizeText(file) + '   Modified ' + modified(file) : '', '36');
    line(file ? clip(name(file), width, { position: 'middle' }) : '', '1');
    line(note || (v.number ? 'Numbers: ' + v.number : '↑↓ Move  Space Mark  → Open  ← Back  q Quit'));
    line('Enter ' + (check ? 'check' : 'download') + ' marked  |  1,3-5 + Enter', '36');
    out.write(
      '\x1b[H' +
        lines
          .slice(0, height)
          .map((s) => s + '\x1b[K')
          .join('\r\n') +
        '\x1b[J'
    );
  }
  let busy = false;
  let done = false;
  async function open(folder) {
    busy = true;
    note = 'Loading folder…';
    draw();
    try {
      const rows = await getFiles(key, folder, loading.signal);
      if (done) return;
      stack.push(view(rows, folder));
      note = '';
      populate();
    } catch {
      note = 'Could not open folder.';
    } finally {
      busy = false;
      if (!done) draw();
    }
  }
  function choose(file, toggle) {
    const id = String(file.fs_id);
    if (toggle && marked.has(id)) marked.delete(id);
    else marked.set(id, { file, folders: folders(), direct: file.direct === true });
  }
  return new Promise((resolve, reject) => {
    const wasRaw = input.isRaw;
    fail = (error) => finish([], error);
    function resize() {
      try {
        draw();
      } catch (error) {
        fail(error);
      }
    }
    function finish(result, error) {
      if (done) return;
      done = true;
      loading?.abort();
      input.off('keypress', press);
      out.off('resize', resize);
      out.off('error', fail);
      input.setRawMode(Boolean(wasRaw));
      input.pause();
      try {
        if (!out.destroyed) out.write('\x1b[?25h\x1b[?1049l');
      } catch (restoreError) {
        error = error || restoreError;
      }
      if (error) reject(error);
      else resolve(result);
    }
    function press(ch, k = {}) {
      try {
        const v = current(),
          { rows, cursor } = v,
          f = rows[cursor];
        const enter = k.name === 'return' || k.name === 'enter';
        if (k.name === 'q' || k.name === 'escape' || (k.ctrl && k.name === 'c')) return finish([]);
        if (busy) return;
        note = '';
        if (k.name === 'up' || k.name === 'down') {
          v.cursor = Math.max(0, Math.min(rows.length - 1, cursor + (k.name === 'up' ? -1 : 1)));
          v.number = '';
        } else if (k.name === 'left' || k.name === 'b') {
          if (stack.length > 1) {
            stack.pop();
            populate();
          }
        } else if (k.name === 'backspace') v.number = v.number.slice(0, -1);
        else if (ch && /^[0-9,-]$/.test(ch)) v.number += ch;
        else if ((enter || k.name === 'space') && v.number) {
          const selected = parseSelection(v.number, rows.length).map((i) => rows[i]);
          v.number = '';
          if (selected.length === 1 && isDir(selected[0])) open(selected[0]).catch(fail);
          else if (!selected.length || selected.some(isDir)) note = 'Choose video numbers or one folder.';
          else {
            for (const item of selected) choose(item, !enter);
            if (enter) return finish([...marked.values()]);
          }
        } else if (enter && marked.size) return finish([...marked.values()]);
        else if (f && isDir(f) && (enter || k.name === 'right' || k.name === 'space')) open(f).catch(fail);
        else if (f && k.name === 'space') choose(f, true);
        else if (enter) note = 'Select a video with Space first.';
        draw();
      } catch (e) {
        finish([], e);
      }
    }
    readline.emitKeypressEvents(input);
    input.setRawMode(true);
    input.on('keypress', press);
    out.on('resize', resize);
    out.on('error', fail);
    input.resume();
    try {
      out.write('\x1b[?1049h\x1b[?25l');
      draw();
      populate();
    } catch (e) {
      finish([], e);
    }
  });
}

module.exports = { menu, metadata, parseSelection, name };
