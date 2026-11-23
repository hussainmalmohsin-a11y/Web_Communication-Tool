// AC-10 / NFR-PERF-01: 50 simulated users hitting the main read endpoints.
// The p95 response time has to be 300 ms or less.
//
// Run it against a running server (local or a test deploy, never one with
// real people on it):
//   LOAD_URL=http://localhost:4000 LOAD_EMAIL=jordan.lee@example.edu LOAD_PASSWORD=... npm run load-test -w server
//
// autocannon keeps 50 connections busy for 30 seconds and reports latency
// percentiles. It gives p97.5 rather than p95, so we check that: if 97.5%
// of requests finish in 300 ms, 95% certainly do.

const autocannon = require('autocannon');

const base = process.env.LOAD_URL || 'http://localhost:4000';
const email = process.env.LOAD_EMAIL;
const password = process.env.LOAD_PASSWORD;
const TARGET_MS = 300;

async function login() {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login failed (${res.status}). Check LOAD_EMAIL and LOAD_PASSWORD.`);
  return res.headers.get('set-cookie').split(';')[0];
}

async function main() {
  if (!email || !password) {
    console.error('Set LOAD_EMAIL and LOAD_PASSWORD to a demo account first.');
    process.exit(1);
  }
  const cookie = await login();

  // The screens people open most: dashboard, conversation list, My Tasks,
  // and a workspace page. One login is shared by all connections, which is
  // fine for timing the server; the rate limit only covers login itself.
  const ws = await fetch(`${base}/api/workspaces`, { headers: { cookie } }).then((r) => r.json());
  const paths = ['/api/workspaces', '/api/conversations', '/api/me/tasks', '/api/auth/me'];
  if (ws.workspaces?.[0]) {
    paths.push(`/api/workspaces/${ws.workspaces[0].id}`, `/api/workspaces/${ws.workspaces[0].id}/tasks`);
  }

  const result = await autocannon({
    url: base,
    connections: 50, // NFR-CAP-01: 50 concurrent users
    duration: 30,
    headers: { cookie },
    requests: paths.map((path) => ({ method: 'GET', path })),
  });

  const p975 = result.latency.p97_5;
  console.log(`requests: ${result.requests.total}, errors: ${result.errors}, non-2xx: ${result.non2xx}`);
  console.log(`latency ms  p50: ${result.latency.p50}  p90: ${result.latency.p90}  p97.5: ${p975}  max: ${result.latency.max}`);

  const pass = p975 <= TARGET_MS && result.errors === 0 && result.non2xx === 0;
  console.log(pass ? `PASS: p97.5 is within ${TARGET_MS} ms` : `FAIL: target is ${TARGET_MS} ms with no errors`);
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
