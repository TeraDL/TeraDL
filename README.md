<div align="center">

# 📦 teradl

**Download videos from Terabox share links, straight from your terminal.**

[![npm version](https://img.shields.io/npm/v/teradl.svg)](https://www.npmjs.com/package/teradl)
[![npm downloads](https://img.shields.io/npm/dt/teradl.svg)](https://www.npmjs.com/package/teradl)
[![license](https://img.shields.io/npm/l/teradl.svg)](./LICENSE)
[![node](https://img.shields.io/node/v/teradl.svg)](https://nodejs.org)

</div>

---

`teradl` grabs the streaming manifest behind a Terabox share link, pulls
every segment, and stitches them into a single clean `.mp4` — no browser
extension, no ad-laden "download" button hunting, no login.

```bash
teradl "https://www.terabox.app/sharing/link?surl=voVe-fyawXGJUBU2OSL4eg"
```

That's it. The file lands in your current folder, named after the video
itself.

---

## ✨ Features

| | |
|---|---|
| 🎬 **Smart filenames** | Output is named from the actual page title — not a generic `output.mp4` |
| 📂 **Flexible output** | Save as a specific file, or drop into a target folder |
| 🧵 **Parallel segment downloads** | All chunks fetch concurrently with live progress bars |
| 🎞️ **Clean remux** | Segments are stream-copied via ffmpeg — no re-encoding, no quality loss |
| 🪶 **No login, no API keys** | Just paste a public share link |
| 🧩 **Modular internals** | Small, readable source files — easy to fork or extend |

---

## 🚀 Install

```bash
npm install -g teradl
```

That's all — `npm install` automatically downloads the headless Chromium
browser `teradl` needs behind the scenes (via a `postinstall` step). If
that download ever fails silently (e.g. flaky network), just run:

```bash
npx playwright install chromium
```

### Requirements

- **Node.js 16+**
- **ffmpeg** available on your system `PATH` — [download here](https://ffmpeg.org/download.html) if you don't have it

---

## 📖 Usage

```bash
teradl "<terabox-share-url>" [-o <file-or-folder>]
```

### Pick videos from a public share

```bash
teradl --pick "<terabox-share-url>" -o ./videos
```

Use ↑/↓ to move, → to open a folder and ← to go back. Space marks or
unmarks videos across folders. Press Enter to download the marked videos
or Q to cancel. You can also type a list like `1,3-5` and press Enter.
The picker shows original sizes, modification dates and durations when available.

`--pick` requires an interactive terminal and uses a directory for `-o`.
Each selection gets a timestamped MP4. Downloads require both `ffmpeg` and
`ffprobe` for remuxing and duration checks. Only publicly playable video streams are supported.
Add `--check` to match player requests to selected file IDs without saving
videos. This checks selection only, not whether the video will play.

### Single video

<table>
<tr><td>

**Default — name from page title**
```bash
teradl "https://www.terabox.app/sharing/link?surl=..."
```
</td><td>
Saves as <code>Movie_720p_x264.mp4</code> in the current folder
</td></tr>
<tr><td>

**Custom filename**
```bash
teradl "https://www.terabox.app/sharing/link?surl=..." -o "my-movie.mp4"
```
</td><td>
Saves exactly as <code>my-movie.mp4</code>
</td></tr>
<tr><td>

**Custom folder**
```bash
teradl "https://www.terabox.app/sharing/link?surl=..." -o "D:\Videos"
```
</td><td>
Saves into <code>D:\Videos\</code>, filename still from the title
</td></tr>
</table>

Filenames are automatically sanitized — invalid characters stripped,
reserved Windows names avoided, length capped — so you never get a save
error over a messy title.

---

## ⚙️ Configuration

If `ffmpeg` isn't on your `PATH`, point `teradl` at it directly:

```bash
# Windows (PowerShell)
$env:TERADL_FFMPEG_PATH = "E:\Tools\ffmpeg\bin\ffmpeg.exe"

# macOS/Linux
export TERADL_FFMPEG_PATH=/usr/local/bin/ffmpeg
```

---

## 🧱 How it works

1. **Playwright** opens the share link headlessly and intercepts the
   HLS (`.m3u8`) streaming request Terabox's player makes internally.
2. The manifest is polled until every segment group has appeared enough
   times to be confident the full playlist has surfaced.
3. Segments are downloaded **in parallel**, each with its own progress bar.
4. **ffmpeg** concatenates and stream-copies them into one `.mp4` — fast,
   because nothing is re-encoded.

```
bin/teradl.js      CLI entry point
src/cli.js          Argument parsing + orchestration
src/browser.js       Locates the stream URL + page title
src/playlist.js      Manifest polling & segment collection
src/downloader.js    Parallel downloads, progress, ffmpeg remux
src/filename.js       Title cleanup & filename sanitization
src/logger.js          Colored, timestamped console output
src/config.js           ffmpeg path & polling defaults
```

---

## ⚠️ Disclaimer

`teradl` only downloads content behind links you already have access to.
You're responsible for having the right to download and use anything you
fetch with it.

---

<div align="center">

MIT © [Abhay Khillare](https://github.com/abhvk) — issues and PRs welcome

</div>
