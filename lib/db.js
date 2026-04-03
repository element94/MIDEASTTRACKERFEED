// db.js — SQLite store for feed items
//
// Responsibilities:
//   - Open (or create) the database and initialise the schema
//   - Insert new items with deduplication (GUID-based)
//   - Query items within a configurable time window

'use strict';

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

const DB_PATH = path.join(__dirname, '..', 'data', 'tracker.db');

// Ensure the data/ directory exists before opening the file
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// WAL journal mode: allows concurrent reads while a write is in progress.
// Much better than the default DELETE mode for a server that reads and writes
// on the same SQLite file.
db.pragma('journal_mode = WAL');

// Enforce foreign-key constraints (good habit even if we don't use them yet)
db.pragma('foreign_keys = ON');

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

db.exec(`
  CREATE TABLE IF NOT EXISTS items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    guid        TEXT    UNIQUE NOT NULL,   -- RSS guid or link URL; dedup key
    title       TEXT    NOT NULL DEFAULT '',
    link        TEXT    NOT NULL DEFAULT '',
    source_name TEXT    NOT NULL DEFAULT '',
    published   TEXT    NOT NULL,          -- ISO-8601 string, e.g. "2026-04-03T14:22:00.000Z"
    ingested    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- Index for the time-range query in getRecentItems()
  CREATE INDEX IF NOT EXISTS idx_items_published ON items (published DESC);
`);

// ---------------------------------------------------------------------------
// Prepared statements (compiled once, reused on every call)
// ---------------------------------------------------------------------------

// INSERT OR IGNORE means duplicate GUIDs are silently skipped.
// result.changes will be 0 for a duplicate, 1 for a new row.
const stmtInsert = db.prepare(`
  INSERT OR IGNORE INTO items (guid, title, link, source_name, published)
  VALUES (@guid, @title, @link, @sourceName, @published)
`);

// The cutoff timestamp is computed in JS and passed as a plain bound value,
// avoiding SQLite string-concatenation tricks.
const stmtRecent = db.prepare(`
  SELECT
    id,
    guid,
    title,
    link,
    source_name  AS sourceName,
    published,
    ingested
  FROM  items
  WHERE published >= ?
  ORDER BY published DESC
`);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Insert a feed item into the database.
 *
 * Deduplication is handled by the UNIQUE constraint on `guid` together with
 * INSERT OR IGNORE — no manual existence check needed.
 *
 * @param {{ guid: string, title: string, link: string, sourceName: string, published: string }} item
 * @returns {number|null} The new row's id, or null if the item was a duplicate.
 */
function insertItem(item) {
  const result = stmtInsert.run({
    guid:       item.guid,
    title:      item.title      || '',
    link:       item.link       || '',
    sourceName: item.sourceName || '',
    published:  item.published  || new Date().toISOString(),
  });

  // result.changes === 0 when INSERT OR IGNORE skipped a duplicate row
  return result.changes > 0 ? Number(result.lastInsertRowid) : null;
}

/**
 * Return items whose `published` timestamp falls within the last `hours` hours,
 * sorted newest first.
 *
 * The cutoff is computed in JavaScript so the query receives a plain ISO string
 * rather than relying on SQLite datetime string manipulation.
 *
 * @param {number} [hours=24]
 * @returns {Array<{ id: number, guid: string, title: string, link: string, sourceName: string, published: string, ingested: string }>}
 */
function getRecentItems(hours = 24) {
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  return stmtRecent.all(cutoff);
}

// ---------------------------------------------------------------------------

module.exports = { insertItem, getRecentItems };
