// ==============================================================================
// Local Development Email Worker & Scheduler (for localhost:8081 testing)
// Runs on http://localhost:8889:
//   - Serves POST /.netlify/functions/send-callback-reminders (immediate trigger)
//   - Polls claim_due_email_events every 30s (10-minute callback reminders)
// Reads credentials ONLY from local gitignored .env / process.env.
// ==============================================================================

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { handleCallbackReminderRequest } from '../lib/server/emailDispatcher.ts';

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.resolve(process.cwd(), '.env'));

const PORT = Number(process.env.LOCAL_EMAIL_PORT || 8889);
const POLL_MS = Number(process.env.LOCAL_EMAIL_POLL_MS || 30000);
let tickInFlight = false;

async function runScheduledTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    const req = new Request(`http://localhost:${PORT}/cron-callback-reminders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ next_run: new Date().toISOString() }),
    });
    const res = await handleCallbackReminderRequest(req, { allowScheduledInvocation: true });
    const data = await res.json().catch(() => ({}));
    if (data?.processed > 0 || !res.ok) {
      console.log(`[local-email-worker] tick HTTP ${res.status}:`, JSON.stringify(data));
    }
  } catch (err) {
    console.error('[local-email-worker] tick error:', err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

const server = http.createServer(async (nodeReq, nodeRes) => {
  const reqUrl = nodeReq.url || '/';
  if (
    reqUrl !== '/.netlify/functions/send-callback-reminders' &&
    !reqUrl.startsWith('/.netlify/functions/send-callback-reminders?')
  ) {
    nodeRes.writeHead(404, { 'Content-Type': 'application/json' });
    nodeRes.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  const chunks = [];
  for await (const chunk of nodeReq) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const rawBody = Buffer.concat(chunks);

  const headers = new Headers();
  for (const [k, v] of Object.entries(nodeReq.headers)) {
    if (Array.isArray(v)) headers.set(k, v.join(', '));
    else if (typeof v === 'string') headers.set(k, v);
  }

  const method = (nodeReq.method || 'GET').toUpperCase();
  const webReq = new Request(`http://localhost:${PORT}${reqUrl}`, {
    method,
    headers,
    body:
      method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || rawBody.length === 0
        ? undefined
        : rawBody,
  });

  try {
    const webRes = await handleCallbackReminderRequest(webReq, { allowScheduledInvocation: false });
    const resHeaders = {};
    webRes.headers.forEach((value, key) => {
      resHeaders[key] = value;
    });
    const outText = await webRes.text();
    console.log(`[local-email-worker] ${method} ${reqUrl} -> ${webRes.status}`, outText);
    nodeRes.writeHead(webRes.status, resHeaders);
    nodeRes.end(outText);
  } catch (err) {
    console.error('[local-email-worker] HTTP handler error:', err?.message || err);
    nodeRes.writeHead(500, { 'Content-Type': 'application/json' });
    nodeRes.end(JSON.stringify({ ok: false, error: err?.message || 'Internal server error' }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `[local-email-worker] Listening on http://localhost:${PORT}/.netlify/functions/send-callback-reminders`
  );
  console.log(`[local-email-worker] Polling due email_events every ${POLL_MS / 1000}s...`);
  runScheduledTick();
  setInterval(runScheduledTick, POLL_MS);
});
