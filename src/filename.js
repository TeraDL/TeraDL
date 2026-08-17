'use strict';

const fsSync = require('fs');
const path = require('path');

// Windows reserved device names (case-insensitive, matched against the base
// name without extension).
const RESERVED_WINDOWS_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

// Video extensions Terabox share-page titles commonly include as part of
// the original filename (e.g. "Movie_720p.mkv"). We strip these before
// re-appending ".mp4", since the download is always remuxed to MP4.
const KNOWN_VIDEO_EXTENSIONS = [
  '.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.ts', '.3gp'
];

// Strip a trailing known video extension from a title, if present.
// "Movie.mkv" -> "Movie"; "Movie" -> "Movie" (unchanged).
function stripKnownVideoExtension(name) {
  const lower = name.toLowerCase();
  for (const ext of KNOWN_VIDEO_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return name.slice(0, name.length - ext.length);
    }
  }
  return name;
}

// Sanitize a string so it is safe to use as a filename (Windows-safe, and a
// strict subset of what's allowed on macOS/Linux too).
// - strips/replaces characters Windows forbids: < > : " / \ | ? *
// - strips control characters
// - trims trailing periods and spaces (Windows disallows these at the end)
// - rewrites reserved device names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
// - caps length so the full path stays well under common OS limits
// - falls back to `fallback` if the result is empty
function sanitizeFilename(rawTitle, fallback = 'output') {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return fallback;
  }

  let name = rawTitle.trim();

  // Replace forbidden characters with a safe substitute.
  name = name.replace(/[<>:"/\\|?*]/g, '_');

  // Strip control characters (0x00-0x1F).
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\x00-\x1F]/g, '');

  // Collapse whitespace runs.
  name = name.replace(/\s+/g, ' ').trim();

  // Trim trailing periods and spaces (Windows strips/rejects these).
  name = name.replace(/[. ]+$/g, '');

  if (!name) {
    return fallback;
  }

  // Guard against reserved device names, with or without an extension.
  const baseNoExt = name.split('.')[0].toUpperCase();
  if (RESERVED_WINDOWS_NAMES.has(baseNoExt)) {
    name = `_${name}`;
  }

  // Cap length (leave headroom for a directory path + ".mp4").
  const MAX_LEN = 150;
  if (name.length > MAX_LEN) {
    name = name.slice(0, MAX_LEN).trim();
    name = name.replace(/[. ]+$/g, ''); // re-trim in case the cut landed badly
  }

  return name || fallback;
}

// Clean a raw <title> value from a Terabox share page down to just the
// underlying filename, stripping trailing site-branding suffixes like
// " - Shared via TeraBox" or " - TeraBox". Returns null if nothing useful
// is left (empty, or just the site name).
function cleanDocumentTitle(docTitle) {
  if (!docTitle) return null;

  let title = docTitle.trim();
  if (!title) return null;

  title = title.replace(/\s*[-|]\s*(shared\s+via\s*)?terabox.*$/i, '').trim();

  if (!title || /^terabox$/i.test(title)) {
    return null;
  }

  return title;
}

// Build the default "<Title>.mp4" filename from a page title.
function titleToOutputFilename(pageTitle) {
  const withoutExt = stripKnownVideoExtension((pageTitle || '').trim());
  return `${sanitizeFilename(withoutExt)}.mp4`;
}

// Resolve the final output path given an optional -o/--output argument and
// the title captured from the page.
//   teradl "URL"                        -> "<Sanitized Title>.mp4"
//   teradl "URL" -o "custom-name.mp4"   -> "custom-name.mp4" (used as-is)
//   teradl "URL" -o "D:\Videos"         -> "D:\Videos\<Sanitized Title>.mp4"
function resolveOutputFile(outputArg, pageTitle) {
  const safeName = titleToOutputFilename(pageTitle);

  if (!outputArg) {
    return safeName;
  }

  const looksLikeDir =
    outputArg.endsWith('/') ||
    outputArg.endsWith('\\') ||
    (fsSync.existsSync(outputArg) && fsSync.statSync(outputArg).isDirectory());

  if (looksLikeDir) {
    return path.join(outputArg, safeName);
  }

  // Explicit filename provided by the user — use it as-is, no override.
  return outputArg;
}

// Last-resort fallback: pull a filename from the M3U8 segment URL's `fn`
// query parameter. Only used when no page title and no explicit -o
// filename are available.
function getFilenameFromUrl(url) {
  try {
    const parsedUrl = new URL(url);
    const params = new URLSearchParams(parsedUrl.search);
    return params.get('fn') || 'output.mp4';
  } catch {
    return 'output.mp4';
  }
}

module.exports = {
  sanitizeFilename,
  stripKnownVideoExtension,
  cleanDocumentTitle,
  titleToOutputFilename,
  resolveOutputFile,
  getFilenameFromUrl
};
