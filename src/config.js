'use strict';

// FFmpeg binary location.
//
// The original script hardcoded a personal Windows path here, which breaks
// for anyone else installing the package. Instead:
//   1. TERADL_FFMPEG_PATH / FFMPEG_PATH env vars let a user point at a
//      specific binary (needed on Windows if ffmpeg isn't on PATH).
//   2. Otherwise we fall back to the bare "ffmpeg" command and rely on it
//      being resolvable via the system PATH.
const FFMPEG_PATH = process.env.TERADL_FFMPEG_PATH || process.env.FFMPEG_PATH || 'ffmpeg';

// How many times a segment "group" must repeat in the live playlist before
// we treat the playlist as complete.
const DEFAULT_REPEAT_COUNT = 8;

// Safety cap on how many times we'll re-poll the M3U8 playlist while
// waiting for it to stabilize.
const DEFAULT_MAX_ATTEMPTS = 50;

module.exports = {
  FFMPEG_PATH,
  DEFAULT_REPEAT_COUNT,
  DEFAULT_MAX_ATTEMPTS
};
