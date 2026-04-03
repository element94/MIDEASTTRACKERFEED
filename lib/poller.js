// poller.js — RSS fetch + poll loop
//
// Responsibilities:
//   - Fetch every source in sources.json on a configurable interval
//   - Run each item through the filter engine
//   - Store matches in SQLite (dedup handled by db.js)
//   - Notify registered listeners when a genuinely new item is stored
//   - Isolate errors per-source so one bad feed never stops the others

'use strict';

const Parser = require('rss-parser');
const sources = require('../config/sources.json');
const { isRelevant } = require('./filter');
const { insertItem } = require('./db');

// ---------------------------------------------------------------------------
// rss-parser instance
// ---------------------------------------------------------------------------
// timeout: per-request network timeout in ms.
// headers: some feeds reject requests without a User-Agent.

const parser = new Parser({
  timeout: 10_000,
  headers: { 'User-Agent': 'MidEastTrackerFeed/1.0 (RSS aggregator)' },
});

// ---------------------------------------------------------------------------
// Listener registry
// ---------------------------------------------------------------------------
// server.js registers a callback here so it can push new items over SSE
// without the poller needing to know anything about HTTP or SSE.

const listeners = [];

/**
 * Register a callback to be called whenever a new item passes the filter
 * and is stored for the first time.
 *
 * @param {function(item: object): void} cb
 */
function onNewItem(cb) {
  listeners.push(cb);
}

// ---------------------------------------------------------------------------
// Date normalisation
// ---------------------------------------------------------------------------
// rss-parser provides two date fields:
//   isoDate — ISO-8601 string if the feed date was parseable (e.g. "2026-04-03T14:22:00.000Z")
//   pubDate  — the raw RFC-2822 string from the feed (e.g. "Thu, 03 Apr 2026 14:22:00 GMT")
//
// db.js stores published as ISO-8601 and uses string comparison (>=) for the
// 24-hour window query. Storing an RFC-2822 string there would silently break
// that query, so we always convert to ISO-8601.

/**
 * Return a valid ISO-8601 date string for a feed entry, or now() as fallback.
 * @param {string|undefined} isoDate - rss-parser's pre-parsed ISO date
 * @param {string|undefined} pubDate - raw RFC-2822 string from the feed
 * @returns {string}
 */
function toISO(isoDate, pubDate) {
  if (isoDate) return isoDate;

  if (pubDate) {
    const d = new Date(pubDate);
    if (!isNaN(d.getTime())) return d.toISOString();
    console.warn(`[poller] Unparseable pubDate: "${pubDate}" — using now`);
  }

  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Per-source polling
// ---------------------------------------------------------------------------

/**
 * Fetch one RSS source, filter its items, store matches, and notify listeners.
 *
 * Never throws — all errors are caught and logged so that one broken feed
 * cannot interrupt processing of the remaining sources.
 *
 * @param {{ name: string, url: string }} source
 */
async function pollSource(source) {
  try {
    const feed = await parser.parseURL(source.url);
    const entries = feed.items ?? [];

    let matched  = 0;
    let inserted = 0;

    for (const entry of entries) {
      // Without a stable identifier we can't deduplicate — skip the entry.
      const guid = entry.guid || entry.id || entry.link;
      if (!guid) continue;

      if (!isRelevant(entry)) continue;
      matched++;

      const item = {
        guid,
        title:      entry.title || '(no title)',
        link:       entry.link  || '',
        sourceName: source.name,
        published:  toISO(entry.isoDate, entry.pubDate),
      };

      const newId = insertItem(item);

      if (newId !== null) {
        // insertItem returns null for duplicates; a number means it's new.
        inserted++;
        const payload = { ...item, id: newId };
        for (const cb of listeners) {
          cb(payload);
        }
      }
    }

    console.log(
      `[poller] ${source.name}: ` +
      `${entries.length} fetched — ${matched} matched filter — ${inserted} new`
    );
  } catch (err) {
    // Log the source name and message; include the URL only at debug level
    // to avoid cluttering the console with long URLs on every error.
    console.error(`[poller] ${source.name}: FAILED — ${err.message}`);
    console.error(`[poller]   url: ${source.url}`);
  }
}

// ---------------------------------------------------------------------------
// Poll loop
// ---------------------------------------------------------------------------
// We use a recursive setTimeout rather than setInterval.
//
// setInterval fires on a fixed clock regardless of how long each poll takes.
// If a poll cycle runs slower than the interval (e.g. due to slow feeds or
// a large backlog), setInterval would start a second cycle before the first
// one finishes, stacking up concurrent fetches.
//
// With setTimeout we always wait for the full cycle to complete before
// scheduling the next one, so polls never overlap.

/**
 * Run one full poll cycle across all sources, then schedule the next.
 * @param {number} intervalMs
 */
async function runLoop(intervalMs) {
  const stamp = new Date().toISOString();
  console.log(`[poller] Cycle start — ${stamp} — ${sources.length} source(s)`);

  // allSettled: even if pollSource somehow throws past its own try/catch,
  // the remaining sources still run.
  await Promise.allSettled(sources.map(pollSource));

  console.log('[poller] Cycle complete — next in ' + intervalMs / 1000 + 's');
  setTimeout(() => runLoop(intervalMs), intervalMs);
}

/**
 * Start the poll loop. Runs an initial cycle immediately on startup,
 * then repeats every `intervalMs` milliseconds.
 *
 * @param {number} [intervalMs=120000] - poll interval (default: 2 minutes)
 */
function startPoller(intervalMs = 2 * 60 * 1000) {
  console.log(`[poller] Starting — interval ${intervalMs / 1000}s`);
  runLoop(intervalMs);
}

// ---------------------------------------------------------------------------

module.exports = { startPoller, onNewItem };
