# teradl

Download videos from Terabox share links to a local MP4 file.

## Install

```bash
npm install
npx playwright install chromium
```

To use as a global CLI command:

```bash
npm install -g .
```

## Usage

```bash
# Default filename: taken from the Terabox page title, sanitized for the OS
teradl "https://www.terabox.app/sharing/link?surl=..."

# Explicit output filename
teradl "https://www.terabox.app/sharing/link?surl=..." -o "my-movie.mp4"

# Explicit output directory (filename still comes from the page title)
teradl "https://www.terabox.app/sharing/link?surl=..." -o "D:\Videos"
```

If no `-o` is given, the output filename is derived from the share page's
title (e.g. `Movie_720p_x264.mp4`), sanitized to be safe on the current OS
(invalid characters stripped, reserved device names avoided, length capped).

## FFmpeg

By default the package expects `ffmpeg` to be available on your system
`PATH`. To point at a specific binary instead (e.g. on Windows if it isn't
on `PATH`), set an environment variable before running:

```bash
set TERADL_FFMPEG_PATH=E:\Tools\ffmpeg\bin\ffmpeg.exe
teradl "https://www.terabox.app/sharing/link?surl=..."
```

## Project layout

```
bin/teradl.js       CLI shebang entry point
src/cli.js           Argument parsing + orchestration
src/browser.js        Playwright: locate the M3U8 stream URL + page title
src/playlist.js       M3U8 polling/parsing, segment URL collection
src/downloader.js     Segment downloads, progress bars, ffmpeg concat
src/filename.js        Filename sanitization, title cleanup, output path
src/logger.js          Colored/timestamped console logging
src/config.js          FFmpeg path + polling defaults
```

## Disclaimer

This tool only downloads content you already have a share link for. Make
sure you have the right to download and use any content you fetch with it.
