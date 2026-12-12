import { performance } from 'node:perf_hooks';

const target = new URL(process.env.AUTHFORGE_BENCHMARK_URL || 'http://127.0.0.1:5000/health');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || !['http:', 'https:'].includes(target.protocol) || target.pathname !== '/health' || target.username || target.password) {
  throw new Error('Benchmark is restricted to a loopback /health endpoint.');
}
const requests = 100;
const concurrency = 10;
const times = [];
let errors = 0;
let next = 0;
const started = performance.now();
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (next < requests) {
    next++;
    const start = performance.now();
    try {
      const res = await fetch(target, { signal: AbortSignal.timeout(5000), redirect: 'error' });
      if (!res.ok || (await res.json()).status !== 'ok') throw new Error('Unexpected health response');
      times.push(performance.now() - start);
    } catch {
      errors++;
    }
  }
}));
times.sort((a,b) => a-b);
const percentile = p => times.length ? Number(times[Math.ceil(times.length*p)-1].toFixed(2)) : null;
console.log(JSON.stringify({ requests, concurrency, successful: times.length, errors, requestsPerSecond: Number((times.length / ((performance.now()-started)/1000)).toFixed(2)), p50Ms: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99) }, null, 2));
if (errors) process.exitCode = 1;
