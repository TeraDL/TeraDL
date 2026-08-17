'use strict';

const { chromium } = require('playwright');
const { logMessage } = require('./logger');
const { cleanDocumentTitle } = require('./filename');

// Try to read the real video/file title from the loaded Terabox page.
// Priority:
//   1. document.title, cleaned of trailing "- TeraBox" style branding
//      (this is the most reliable source — Terabox sets it to the exact
//      original filename, e.g. "Movie_720p_x264.mkv").
//   2. A handful of likely DOM selectors, as a fallback if the <title>
//      turns out to be empty or generic.
const TITLE_ELEMENT_SELECTORS = [
  '.wp-s-agile-file-name',
  '.wp-s-agile-header-title',
  '.file-name',
  '.filename',
  '[class*="file-name"]',
  '[class*="fileName"]',
  '[class*="file_name"]',
  '.header-title',
  'h1'
];

async function getPageTitle(page) {
  try {
    const docTitle = await page.title();
    const cleaned = cleanDocumentTitle(docTitle);
    if (cleaned) {
      return cleaned;
    }
  } catch (e) {
    // Fall through to DOM selectors.
  }

  try {
    const titleFromElement = await page.evaluate((selectors) => {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        const text = el && el.textContent && el.textContent.trim();
        if (text) return text;
      }
      return null;
    }, TITLE_ELEMENT_SELECTORS);

    if (titleFromElement) {
      return titleFromElement;
    }
  } catch (e) {
    // Ignore — no title available.
  }

  return null;
}

// Fetch the initial M3U8 stream URL (and page title) using Playwright.
// The title is captured in the same page load so we never need to launch
// a second browser just to read it.
async function fetchInitialVideoUrl(pageUrl) {
  let foundUrl = null;
  let pageTitle = null;
  logMessage('Opening browser to fetch initial stream URL...');

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled']
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();

  await new Promise(async (resolve) => {
    page.on('request', (request) => {
      const url = request.url();
      if (url.includes('/share/streaming') && url.includes('M3U8_SUBTITLE_SRT')) {
        const videoUrl = url.replace('M3U8_SUBTITLE_SRT', 'M3U8_FLV_264_480');
        logMessage(`Found 480p stream URL: ${videoUrl}`, 'success');
        foundUrl = videoUrl;
        resolve();
      }
    });
    try {
      await page.goto(pageUrl, { timeout: 30000 });
    } catch (error) {
      logMessage(`Failed to load page: ${error.message}`, 'error');
      resolve();
    }
  });

  try {
    pageTitle = await getPageTitle(page);
    if (pageTitle) {
      logMessage(`Page title: ${pageTitle}`, 'success');
    } else {
      logMessage('Could not determine page title, will fall back to a generic name.', 'info');
    }
  } catch (e) {
    logMessage(`Failed to read page title: ${e.message}`, 'error');
  }

  await browser.close();
  return { url: foundUrl, title: pageTitle };
}

module.exports = { fetchInitialVideoUrl, getPageTitle };
