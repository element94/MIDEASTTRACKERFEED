// server.js — Express app
//
// Responsibilities:
//   - Serve the static frontend from public/
//   - GET /api/items  — REST endpoint returning recent items as JSON
//   - GET /api/stream — SSE endpoint pushing new items in real time
//   - Start the RSS poller on server startup

'use strict';

const express = require('express');
const path    = require('path');

const { startPoller, onNewItem } = require('./lib/poller');
const { getRecentItems }         = require('./lib/db');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT             = parseInt(process.env.PORT             || '3000',   10);
const LOOKBACK_HOURS   = parseInt(process.env.LOOKBACK_HOURS   || '24',     10);
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '120000', 10);

// Keepalive comment interval for SSE connections.
// Proxies and some browsers close connections that have been silent for
// more than ~30–60 s. Sending a comment every 25 s keeps them alive.
// SSE comment lines (starting with ':') are ignored by EventSource.
const SSE_KEEPALIVE_MS = 25_000;

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

const app = express();

// ---------------------------------------------------------------------------
// Static files — serves public/index.html and any other assets
// ---------------------------------------------------------------------------

app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// GET /api/items
//
// Returns the last LOOKBACK_HOURS hours of stored items as a JSON array,
// sorted newest first. Used by the frontend on initial page load to populate
// the feed before the SSE stream takes over.
// ---------------------------------------------------------------------------

app.get('/api/items', (req, res) => {
  try {
    const items = getRecentItems(LOOKBACK_HOURS);
    res.json(items);
  } catch (err) {
    console.error('[api] /api/items error:', err.message);
    res.status(500).json({ error: 'Failed to retrieve items.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/stream  (Server-Sent Events)
//
// Keeps the HTTP connection open and pushes a JSON event for each new item
// as soon as the poller stores it. The frontend opens one EventSource and
// prepends arriving items to the feed without polling.
//
// SSE event format:
//   id: <db row id>          — lets EventSource send Last-Event-ID on reconnect
//   data: <JSON item object> — the item payload
//
// The 'id' field is important: if the connection drops, the browser
// automatically reconnects and sends Last-Event-ID in the request headers.
// A future enhancement could use this to replay missed events.
// ---------------------------------------------------------------------------

const sseClients = new Set();

app.get('/api/stream', (req, res) => {
  // Required SSE headers:
  //   Content-Type: text/event-stream — tells the browser to use EventSource protocol
  //   Cache-Control: no-cache        — prevents any intermediate cache from buffering
  //   Connection: keep-alive         — HTTP/1.1: keep the TCP connection open
  //   X-Accel-Buffering: no          — tells nginx not to buffer this response;
  //                                    without this, events are held until nginx's
  //                                    buffer fills and SSE appears to "not work"
  res.setHeader('Content-Type',      'text/event-stream');
  res.setHeader('Cache-Control',     'no-cache');
  res.setHeader('Connection',        'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  // Flush headers immediately — Express buffers by default; the SSE stream
  // only starts flowing once the browser receives the response headers.
  res.flushHeaders();

  // retry: instructs the browser's EventSource to wait 3 s before attempting
  // to reconnect if the connection closes. Written once at the top of the stream.
  res.write('retry: 3000\n\n');

  sseClients.add(res);
  console.log(`[sse] Client connected — ${sseClients.size} active`);

  // Periodic keepalive: write a comment line so proxies don't close the
  // connection during quiet periods between poll cycles.
  const keepaliveTimer = setInterval(() => {
    res.write(': keepalive\n\n');
  }, SSE_KEEPALIVE_MS);

  // Clean up when the client closes the tab or navigates away.
  req.on('close', () => {
    clearInterval(keepaliveTimer);
    sseClients.delete(res);
    console.log(`[sse] Client disconnected — ${sseClients.size} active`);
  });
});

// ---------------------------------------------------------------------------
// Broadcast
//
// Called by the poller (via onNewItem) for each new item that passes the
// filter and is stored in SQLite for the first time.
// ---------------------------------------------------------------------------

/**
 * Send a new item to every connected SSE client.
 * Dead clients (broken pipe, etc.) are caught individually and removed from
 * the Set so they don't accumulate.
 *
 * @param {{ id: number, guid: string, title: string, link: string, sourceName: string, published: string }} item
 */
function broadcast(item) {
  // Build the SSE chunk once, reuse for all clients.
  const chunk = `id: ${item.id}\ndata: ${JSON.stringify(item)}\n\n`;

  for (const client of sseClients) {
    try {
      client.write(chunk);
    } catch (err) {
      // write() can throw if the socket has already closed on the client side
      // but the 'close' event hasn't fired yet. Remove the dead client now.
      console.error('[sse] Write failed, pruning dead client:', err.message);
      sseClients.delete(client);
    }
  }
}

// Register the broadcast function with the poller before it starts.
// onNewItem just pushes the callback into an array — safe to call any time.
onNewItem(broadcast);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log(`[server] Listening on http://localhost:${PORT}`);
  console.log(`[server] Lookback window : ${LOOKBACK_HOURS}h`);
  console.log(`[server] Poll interval   : ${POLL_INTERVAL_MS / 1000}s`);
  startPoller(POLL_INTERVAL_MS);
});
