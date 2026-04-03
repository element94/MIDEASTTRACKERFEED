# Middle East War 2026 Tracker

## Project Overview

A lightweight, real-time RSS feed aggregator focused on the 2026 Iran–US conflict and related regional developments. The app polls configured RSS sources, filters for conflict-relevant items using two-group AND keyword logic, deduplicates via SQLite, and pushes new items to a browser frontend via Server-Sent Events (SSE).

This is a personal learning project and proof of concept. Keep it simple, readable, and avoid over-engineering.

## Tech Stack

- **Runtime:** Node.js (latest LTS)
- **Backend:** Express
- **Database:** SQLite (via `better-sqlite3`)
- **RSS parsing:** `rss-parser` npm package
- **Frontend:** Plain HTML + vanilla JavaScript + CSS (no frameworks, no build tools)
- **Live updates:** Server-Sent Events (SSE) — NOT WebSockets

## Architecture

```
[RSS Sources] --> [Poller (every 2-3 min)] --> [Filter] --> [SQLite] --> [SSE] --> [Browser]
                                                                    |
                                                          [HTTP GET /api/items]
                                                                    |
                                                              [Browser on load]
```

### Backend Components

1. **RSS Poller** — runs on a configurable interval (default: 2 minutes). Fetches all sources defined in `sources.json`. Logs errors per-source but never crashes on a single feed failure.

2. **Filter Engine** — applies two-group AND logic. An item passes if it matches at least one term from `conflictActors` AND at least one term from `conflictTerms`. Matching is case-insensitive against both the item title and description/summary fields. Keyword lists are defined in `filters.json`.

3. **SQLite Store** — deduplicates items by GUID or link URL. Stores: guid, title, link, source name, published timestamp, ingested timestamp. Items older than 24 hours are excluded from the feed served to the frontend (configurable via `config.json` or environment variable).

4. **SSE Endpoint** (`GET /api/stream`) — keeps connections open. Pushes new items as they pass filtering and deduplication. Each event is a JSON object with the feed item fields.

5. **REST Endpoint** (`GET /api/items`) — returns recent items (last 24 hours) as JSON array, sorted newest-first. Used by the frontend on initial page load to populate the feed before SSE takes over.

### Frontend

Single `index.html` served from an Express static directory. On load:
1. Fetch recent items from `GET /api/items` and render them.
2. Open an `EventSource` connection to `GET /api/stream`.
3. Prepend new items to the feed as they arrive via SSE.

Each feed item displays:
- **Headline** (clickable link to original article, opens in new tab)
- **Source name** (e.g. "Al Jazeera", "BBC Middle East")
- **Published timestamp** (relative or absolute, human-readable)

Design should be clean, readable, dark-friendly. No heavy styling — functional and legible.

## Configuration Files

### `sources.json`
```json
[
  {
    "name": "Al Jazeera",
    "url": "https://www.aljazeera.com/xml/rss/all.xml"
  },
  {
    "name": "BBC Middle East",
    "url": "https://feeds.bbci.co.uk/news/world/middle_east/rss.xml"
  },
  {
    "name": "Middle East Monitor",
    "url": "https://www.middleeastmonitor.com/feed/"
  }
]
```

### `filters.json`
```json
{
  "conflictActors": [
    "iran", "iranian", "irgc", "quds force",
    "united states", "u.s.", "us military", "pentagon", "centcom",
    "iraq", "iraqi",
    "syria", "syrian",
    "lebanon", "lebanese",
    "yemen", "yemeni",
    "bahrain",
    "hezbollah", "houthis", "ansar allah",
    "hamas",
    "pmf", "popular mobilisation", "popular mobilization",
    "israel", "israeli", "idf",
    "strait of hormuz", "persian gulf", "red sea", "gulf of oman"
  ],
  "conflictTerms": [
    "airstrike", "air strike", "missile", "drone", "strike",
    "bomb", "bombing", "attack", "military", "war",
    "conflict", "escalation", "retaliation", "ceasefire",
    "sanctions", "troops", "deployment", "naval",
    "nuclear", "enrichment", "proxy",
    "casualties", "killed", "wounded",
    "invasion", "occupation", "blockade", "interception",
    "fighter jet", "warship", "carrier",
    "tension", "hostilities", "clashes"
  ]
}
```

These lists are a starting point. They WILL need tuning — expect false negatives initially. When adding terms, consider both the specificity (avoiding noise) and the recall (not missing relevant stories). This is flagged as a known area for future refinement.

## Project Structure

```
me-war-tracker/
├── CLAUDE.md
├── package.json
├── server.js              # Express app, SSE endpoint, REST endpoint
├── lib/
│   ├── poller.js          # RSS fetch + poll loop
│   ├── filter.js          # Two-group AND keyword filter
│   └── db.js              # SQLite init, insert, query, dedup
├── config/
│   ├── sources.json       # RSS source definitions
│   └── filters.json       # Keyword filter lists
├── public/
│   └── index.html         # Frontend (HTML + CSS + JS, single file)
└── data/
    └── tracker.db         # SQLite database (created at runtime)
```

## Development Guidelines

- This is a learning project. Write clear, well-commented code. Favour readability over cleverness.
- No TypeScript — plain JavaScript throughout.
- No frontend build tools or bundlers. The `index.html` is self-contained.
- Use `console.log` / `console.error` for logging. No logging frameworks at POC stage.
- Handle RSS fetch errors gracefully per-source — log the error, skip the source, continue the poll cycle.
- The SQLite database file goes in `data/` and is gitignored.
- Environment: Fedora Workstation 43, developed in Claude Code.

## Startup

```bash
npm install
node server.js
# App listens on http://localhost:3000 (or configured port)
```

Background service (systemd unit) is planned for later — not in POC scope.

## Future Enhancements (out of scope for POC)

- Systemd service for background running
- Filter refinement and possible NLP-based relevance scoring
- Additional RSS sources (added via `sources.json`)
- Source credibility tagging
- Search/filter within the displayed feed
- Mobile-responsive layout improvements
- Item read/unread state
