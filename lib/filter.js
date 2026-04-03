// filter.js — Two-group AND keyword filter
//
// An item is considered relevant when its text contains:
//   at least one term from conflictActors  (WHO is involved)
//   AND
//   at least one term from conflictTerms   (WHAT is happening)
//
// Both groups must match — this keeps general political news about the region
// out while still catching conflict-specific stories.

'use strict';

const { conflictActors, conflictTerms } = require('../config/filters.json');

// ---------------------------------------------------------------------------
// Pre-process filter terms once at module load
// ---------------------------------------------------------------------------
// Lowercasing here means matchesAny() never has to call toLowerCase() on the
// term list — only the per-item haystack string needs lowercasing at runtime.

const actorTerms    = conflictActors.map(t => t.toLowerCase());
const eventTerms    = conflictTerms.map(t => t.toLowerCase());

// ---------------------------------------------------------------------------
// HTML stripping
// ---------------------------------------------------------------------------
// RSS <description> fields often embed raw HTML. Without stripping, a tag like
//   <a href="https://www.iran-daily.com/…">
// would match "iran" even though it appears in a URL, not the article text.
// rss-parser's `contentSnippet` field is already stripped, but `content` and
// `summary` may not be — strip everything for consistency.

const TAG_RE    = /<[^>]+>/g;
const ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#39|nbsp);/g;

const ENTITIES = {
  '&amp;':  '&',
  '&lt;':   '<',
  '&gt;':   '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;':  "'",
  '&nbsp;': ' ',
};

/**
 * Remove HTML tags and decode common entities from a string.
 * @param {string} str
 * @returns {string}
 */
function stripHtml(str) {
  return str
    .replace(TAG_RE,    ' ')
    .replace(ENTITY_RE, match => ENTITIES[match] ?? match);
}

// ---------------------------------------------------------------------------
// Core matching
// ---------------------------------------------------------------------------

/**
 * Return true if the pre-lowercased haystack contains any of the
 * pre-lowercased terms.
 *
 * Both arguments are expected to already be lowercase so this function
 * does no case conversion itself — that work is done once per item
 * in isRelevant(), not once per (item × term) pair.
 *
 * @param {string}   lowerHaystack
 * @param {string[]} lowerTerms
 * @returns {boolean}
 */
function matchesAny(lowerHaystack, lowerTerms) {
  for (const term of lowerTerms) {
    if (lowerHaystack.includes(term)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Decide whether a parsed RSS item is relevant to the conflict.
 *
 * Field priority for the body text:
 *   1. contentSnippet — rss-parser's pre-stripped plain-text summary (preferred)
 *   2. content        — raw HTML body; stripped here
 *   3. summary        — some feeds use this instead; stripped here
 *
 * @param {object} item - a parsed item object from rss-parser
 * @returns {boolean}
 */
function isRelevant(item) {
  const titleRaw = item.title || '';

  // contentSnippet is already plain text; content/summary may contain HTML
  const bodyRaw = item.contentSnippet
    || item.content
    || item.summary
    || '';

  // Strip, join, lowercase — one allocation, one toLower, reused for both checks
  const haystack = (stripHtml(titleRaw) + ' ' + stripHtml(bodyRaw)).toLowerCase();

  const hasActor = matchesAny(haystack, actorTerms);
  if (!hasActor) return false; // short-circuit: skip eventTerms scan entirely

  return matchesAny(haystack, eventTerms);
}

module.exports = { isRelevant };
