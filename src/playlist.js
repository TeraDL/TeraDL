'use strict';

const m3u8Parser = require('m3u8-parser');
const axios = require('axios');
const querystring = require('querystring');
const { logMessage } = require('./logger');
const { downloadAndCombineTS } = require('./downloader');
const { getFilenameFromUrl } = require('./filename');

// Parse an M3U8 playlist to get segment metadata.
async function getSegmentMetadata(m3u8Url) {
  try {
    const response = await axios.get(m3u8Url, { timeout: 10000 });
    const parser = new m3u8Parser.Parser();
    parser.push(response.data);
    parser.end();
    const playlist = parser.manifest;

    if (!playlist.segments || playlist.segments.length === 0) {
      logMessage('Empty playlist received', 'error');
      return [];
    }

    return playlist.segments.map((seg, index) => {
      let url = seg.uri;
      if (!url.startsWith('http')) {
        const baseUri = m3u8Url.substring(0, m3u8Url.lastIndexOf('/'));
        url = `${baseUri}/${url}`;
      }
      const parsedUrl = new URL(url);
      const params = querystring.parse(parsedUrl.search.slice(1));
      // Several byte ranges can refer to the same TS object. The first
      // number identifies the transcode, the second is the playback order.
      const match = parsedUrl.pathname.match(/_\d+_(\d+)_ts(?=\/|$)/);
      const groupId = match ? parsedUrl.pathname : `unknown_${index}`;
      return {
        url,
        groupId,
        order: match ? Number(match[1]) : 0,
        duration: seg.duration || 30, // Assume 30s if not specified
        size: parseInt(params.size || 0, 10),
        range: params.range || '0-0'
      };
    });
  } catch (error) {
    logMessage(`Failed to parse M3U8 playlist: ${error.message}`, 'error');
    return [];
  }
}

// Update the `range` query parameter in a segment URL to a fixed value that
// covers the full segment.
function updateRangeInUrl(rawUrl) {
  try {
    const [baseUrl, queryString] = rawUrl.split('?');
    if (!queryString) return rawUrl;

    const updatedQuery = queryString
      .split('&')
      .map(param => (param.startsWith('range=') ? 'range=0-9999999999' : param))
      .join('&');

    return `${baseUrl}?${updatedQuery}`;
  } catch (e) {
    return '[Invalid URL]';
  }
}

// Poll the M3U8 playlist, collecting segment groups until each has repeated
// `repeatCount` times (a signal the live playlist has fully surfaced all
// segments), then download and combine them into `outputFile`.
async function listSegmentUrlsUntilRepeat(m3u8Url, repeatCount = 3, maxAttempts = 1000, outputFile) {
  const groupCounts = {};
  let attempt = 0;
  let allGroupsReached = false;

  while (!allGroupsReached && attempt < maxAttempts) {
    attempt++;
    logMessage(`Attempt ${attempt}: Fetching segments...`, 'progress');
    const segments = await getSegmentMetadata(m3u8Url);

    if (!segments.length) {
      logMessage('No segments found in playlist.', 'error');
      await new Promise(resolve => setTimeout(resolve, 2000));
      continue;
    }

    // Count appearances across playlist polls, not ranges within one poll.
    const seen = new Set();
    for (const { groupId, order, url } of segments) {
      if (seen.has(groupId)) continue;
      seen.add(groupId);
      if (!groupCounts[groupId]) {
        groupCounts[groupId] = { count: 0, url, order };
      }
      groupCounts[groupId].count++;
    }

    allGroupsReached = Object.values(groupCounts).length > 0 &&
      Object.values(groupCounts).every(g => g.count >= repeatCount);
  }

  logMessage(`Group repeat summary (repeatCount=${repeatCount}):`, 'success');

  const sortedGroups = Object.entries(groupCounts).sort(([, a], [, b]) => a.order - b.order);

  const modifiedUrls = [];
  sortedGroups.forEach(([groupId, info], idx) => {
    const originalUrl = info.url;
    const modifiedUrl = updateRangeInUrl(originalUrl);
    modifiedUrls.push(modifiedUrl);

    console.log(`[${idx + 1}] ${groupId} - seen ${info.count} times`);
    console.log(`  Original: ${originalUrl}`);
    console.log(`  Modified: ${modifiedUrl}`);
  });

  // Use the resolved output filename (webpage title, custom -o path, or
  // final fallback) — never silently fall back to the M3U8 `fn` parameter
  // when a real filename is already available.
  const finalOutputFile = outputFile || getFilenameFromUrl(modifiedUrls[0]);

  if (modifiedUrls.length > 0) {
    await downloadAndCombineTS(modifiedUrls, finalOutputFile);
  }
}

module.exports = { getSegmentMetadata, updateRangeInUrl, listSegmentUrlsUntilRepeat };
