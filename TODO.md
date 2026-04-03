# Middle East War 2026 Tracker — Enhancement Backlog

## Quick Wins

- [ ] **Dynamic source reloading** — Modify poller to re-read `sources.json` from disk each cycle so new sources are picked up without server restart.
- [ ] **Frontend source input** — Add a form to the webpage for adding new RSS sources (name + URL) that writes to `sources.json` via a POST endpoint.

## Ongoing

- [ ] **Filter tuning** — Monitor feed quality and adjust keyword lists in `filters.json`. Known issues: "US" as an actor term is too broad and lets noise through. BBC and MEMO have very high pass rates (~80%) suggesting the filter adds little value for already-scoped sources. Consider source-specific filter rules.

## Infrastructure

- [ ] **Systemd service** — Create `me-tracker.service` unit file so the app starts on boot and runs as a background service on Fedora.
- [ ] **Tailscale** — Install and configure for secure remote access to the tracker from phone/laptop without exposing ports publicly.
- [ ] **Railway deployment** — Push repo to GitHub and deploy to Railway for cloud hosting. Removes dependency on Fedora machine being on. Requires reviewing SQLite persistence on Railway's platform.

## Future Ideas

- [ ] **Source credibility tagging** — Add a credibility or category field to `sources.json` and display it in the UI.
- [ ] **Search/filter within feed** — Client-side text filter to search displayed items.
- [ ] **Read/unread state** — Track which items have been clicked/read.
- [ ] **Mobile-responsive layout** — Improve frontend for phone/tablet viewing.
