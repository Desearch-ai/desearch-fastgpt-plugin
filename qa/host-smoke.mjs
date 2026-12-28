/* global process, fetch, AbortSignal, FormData, Blob, URL, console */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
const base = process.env.FASTGPT_PLUGIN_URL ?? 'http://127.0.0.1:26353';
const token = process.env.FASTGPT_PLUGIN_TOKEN;
const key = process.env.DESEARCH_API_KEY;
assert(token && key, 'Set FASTGPT_PLUGIN_TOKEN and DESEARCH_API_KEY at runtime.');
const invalidKey = process.env.QA_INVALID_API_KEY || `invalid-qa-${randomUUID()}`;
assert(invalidKey !== key, 'The invalid test key must differ from the live key.');
const pluginId = 'desearchFastgptIntegration';
const packageName = `${pluginId}.pkg`;
const headers = { Authorization: `Bearer ${token}` };
const request = async (path, init = {}) => {
  const response = await fetch(`${base}/api${path}`, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(90000) });
  assert(response.ok, `Host request failed (${response.status})`);
  return response.json();
};
const jsonPost = (path, body) => request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const pkg = await readFile(new URL(`../${packageName}`, import.meta.url));
const digest = createHash('sha256').update(pkg).digest('hex');
// Inspect the current installation before staging a candidate. Compare the
// host-computed content etag, so a rerun can never test a stale package.
let listed = await request('/plugins');
let installed = listed.data?.find((item) => item.pluginId === pluginId && item.version === '0.1.0');
{
  const form = new FormData(); form.append('files', new Blob([pkg]), packageName);
  const upload = await request('/plugin/upload', { method: 'POST', body: form });
  assert.equal(upload.data.failed?.length ?? 0, 0, 'Package upload failed');
  const plugin = upload.data.plugins.find((item) => item.pluginId === pluginId);
  assert(plugin, 'Uploaded plugin is absent');
  const { version, etag } = plugin;
  if (installed?.etag !== etag) {
  const confirmed = await jsonPost('/plugin/confirm', { uniqueIds: [{ pluginId, version, etag }], source: 'system' });
  assert.equal(confirmed.data.failed.length, 0, 'Package activation failed');
  listed = await request('/plugins');
  installed = listed.data.find((item) => item.pluginId === pluginId && item.etag === etag);
  }
}
assert(installed, 'Plugin was not installed');
const detail = await request(`/tool?pluginId=${pluginId}&version=0.1.0&source=system`);
const systemVar = { app: { id: 'desearch-qa', name: 'Desearch QA' }, chat: { chatId: 'desearch-qa' }, invokeToken: 'local-unused', time: new Date().toISOString() };
const run = async (input, secrets) => {
  const response = await fetch(`${base}/api/tool/runStream`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pluginId, version: '0.1.0', source: 'system', input, secrets, systemVar }),
    signal: AbortSignal.timeout(90000)
  });
  const text = await response.text();
  assert(!text.includes(key) && !text.includes(invalidKey), 'Secret or invalid test key exposed in host response');
  return { status: response.status, text };
};
const searches = [];
for (const query of ['FastGPT plugin development documentation', 'NASA James Webb space telescope discoveries']) {
  const result = await run({ query }, { apiKey: key });
  assert.equal(result.status, 200);
  const events = result.text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line.replace(/^data:\s*/, '')));
  const final = events.find((event) => event.type === 'response');
  assert(final, 'No successful host response event');
  assert(final.data.results.length > 0, 'No useful sources');
  for (const source of final.data.results) { assert(source.title.trim()); assert(source.url.startsWith('https://')); }
  searches.push({ query, status: result.status, results: final.data.results });
}
const negatives = [];
for (const [name, input, secrets] of [
  ['missing-key', { query: 'FastGPT docs' }, {}],
  ['invalid-key', { query: 'FastGPT docs' }, { apiKey: invalidKey }],
  ['blank-query', { query: ' ' }, { apiKey: key }],
  ['invalid-offset', { query: 'FastGPT docs', start: -1 }, { apiKey: key }],
  ['later-results', { query: 'FastGPT docs', start: 10 }, { apiKey: key }]
]) {
  const result = await run(input, secrets);
  assert(!result.text.includes('"type":"response"'), `${name} unexpectedly succeeded`);
  assert(/error|invalid|failed/i.test(result.text), `${name} was not rejected`);
  if (['blank-query', 'invalid-offset', 'later-results'].includes(name)) assert(result.text.includes('Invalid search input'), 'Input was not rejected locally');
  negatives.push({ name, status: result.status, response: result.text });
}
const report = { environment: 'Official FastGPT Plugin HTTP service and local-pool child-process runtime; no CLI mock', packageSha256: digest, installed, secretSchema: detail.data.secretSchema, searches, negatives };
await writeFile(process.env.QA_REPORT ?? 'host-smoke.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: true, packageSha256: digest, searches: searches.map(({ query, results }) => ({ query, count: results.length, first: results[0] })), negatives: negatives.map(({ name, status }) => ({ name, status })) }, null, 2));
