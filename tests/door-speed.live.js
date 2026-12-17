// Times door check-ins against the LIVE Apps Script, after a deployment. Not part of `npm test`.
// It checks in ONE ticket you choose (use your own test ticket): the first scan counts one visit, the rest
// are repeat scans within two minutes, which the backend does not count again.
//
//   DOOR_PIN=… TICKET=HEA26-XXXXXX node tests/door-speed.live.js
//
// The PIN is read from the environment only; never write it into a file in this public repo.
const fs = require('node:fs');
const path = require('node:path');

const PIN = process.env.DOOR_PIN, TICKET = process.env.TICKET, RUNS = Number(process.env.RUNS || 6);
if (!PIN || !TICKET) { console.error('Set DOOR_PIN and TICKET'); process.exit(2); }
const build = fs.readFileSync(path.join(__dirname, '..', 'build.py'), 'utf8');
const ENDPOINT = (build.match(/https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/) || [])[0];
if (!ENDPOINT) { console.error('No REGISTER_ENDPOINT in build.py'); process.exit(2); }

(async () => {
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = Date.now();
    const res = await fetch(ENDPOINT, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'checkin', ticket: TICKET, pin: PIN }) });
    const out = await res.json();
    const ms = Date.now() - t0; times.push(ms);
    console.log(`scan ${i + 1}: ${ms} ms  ok=${out.ok} repeat=${out.repeat || false} visits=${out.visits || ''} ${out.error || ''}`);
    if (!out.ok) process.exitCode = 1;
  }
  times.sort((a, b) => a - b);
  console.log(`median ${times[Math.floor(times.length / 2)]} ms, slowest ${times[times.length - 1]} ms`);
})();
