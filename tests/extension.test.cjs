const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function popup({ url = 'https://example.com/', created = true, failure = false, live = false, apiUrl = 'http://127.0.0.1:8020', captureToken = '', status = 200, malformed = false } = {}) {
  const elements = new Map();
  const calls = [];
  const element = (selector) => {
    if (!elements.has(selector)) elements.set(selector, { disabled: selector === '#capture', textContent: '', href: '', listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } });
    return elements.get(selector);
  };
  const context = {
    document: { querySelector: element },
    chrome: { storage: { local: { get: async () => ({ apiUrl, captureToken }) } }, tabs: { query: async () => [{ url, title: 'Example' }] } },
    AbortSignal, TypeError,
    fetch: async (target, options) => {
      calls.push({ target, options });
      if (failure) throw new TypeError('Failed to fetch');
      if (live) return fetch(target, options);
      return { status, ok: status === 200, json: async () => malformed ? {} : ({ created, source: { id: 'abc' } }) };
    },
  };
  vm.runInNewContext(fs.readFileSync('extension/popup.js', 'utf8'), context);
  return { element, calls };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('captures the active tab URL into the shared API', async () => {
  const app = popup(); await settle();
  assert.equal(app.element('#capture').disabled, false);
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.equal(app.calls[0].target, 'http://127.0.0.1:8020/api/sources');
  assert.deepEqual(JSON.parse(app.calls[0].options.body), { url: 'https://example.com/' });
  assert.match(app.element('#status').textContent, /Saved/);
  assert.equal(app.element('#inbox').href, 'http://127.0.0.1:8020/sources/abc');
});
test('reports a duplicate instead of claiming a new capture', async () => {
  const app = popup({ created: false }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.match(app.element('#status').textContent, /Already/);
});
test('does not capture chrome internal pages', async () => {
  const app = popup({ url: 'chrome://extensions' }); await settle();
  assert.equal(app.element('#capture').disabled, true);
  assert.equal(app.calls.length, 0);
  assert.match(app.element('#status').textContent, /HTTP or HTTPS/);
});
test('explains an unavailable local server and allows retry', async () => {
  const app = popup({ failure: true }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.equal(app.element('#capture').disabled, false);
  assert.match(app.element('#status').textContent, /uv run signal serve/);
});
test('manifest grants localhost by default and requests HTTPS hosts optionally', () => {
  const manifest = JSON.parse(fs.readFileSync('extension/manifest.json', 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*', 'http://localhost/*']);
  for (const file of [manifest.action.default_popup, manifest.options_page]) assert.ok(fs.existsSync('extension/' + file));
});
test('popup captures through the running real Signal API', { skip: !process.env.SIGNAL_LIVE_EXTENSION }, async () => {
  const app = popup({ live: true }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.match(app.element('#status').textContent, /Saved|Already/);
  assert.match(app.element('#inbox').href, /\/sources\/[a-f0-9]{64}$/);
});

test('hosted captures send the token only in a header and do not follow redirects', async () => {
  const app = popup({ apiUrl: 'https://signal.example', captureToken: 'test-token' }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  const { target, options } = app.calls[0];
  assert.equal(target, 'https://signal.example/api/sources');
  assert.equal(options.headers.Authorization, 'Bearer test-token');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.body.includes('test-token'), false);
  assert.match(app.element('#status').textContent, /Saved/);
});
for (const status of [401, 403]) test(`authentication error ${status} is not reported as saved`, async () => {
  const app = popup({ apiUrl: 'https://signal.example', captureToken: 'wrong', status }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.match(app.element('#status').textContent, /Access denied/);
  assert.equal(app.element('#capture').disabled, false);
  assert.equal(app.element('#inbox').href, 'https://signal.example');
});
test('hosted captures require a token', async () => {
  const app = popup({ apiUrl: 'https://signal.example' }); await settle();
  assert.equal(app.element('#capture').disabled, true);
  assert.match(app.element('#status').textContent, /capture token/);
});
test('malformed success response is not a saved capture', async () => {
  const app = popup({ malformed: true }); await settle();
  await app.element('#capture').listeners.click({ target: app.element('#capture') });
  assert.match(app.element('#status').textContent, /not confirmed saved/);
  assert.equal(app.element('#capture').disabled, false);
});

async function settings({ address = 'https://signal.example/', token = 'test-token', granted = true } = {}) {
  const elements = new Map(), writes = [], permissions = [];
  const element = selector => {
    if (!elements.has(selector)) elements.set(selector, { value: '', listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } });
    return elements.get(selector);
  };
  vm.runInNewContext(fs.readFileSync('extension/options.js', 'utf8'), {
    URL, document: { querySelector: element },
    chrome: {
      storage: { local: { get: async defaults => defaults, set: async value => writes.push(value) } },
      permissions: { request: async value => { permissions.push(value); return granted; } },
    },
  });
  await settle();
  element('#api-url').value = address;
  element('#capture-token').value = token;
  await element('#options').listeners.submit({ preventDefault() {} });
  return { element, writes, permissions };
}
test('settings request only the selected HTTPS host and save normalized origin', async () => {
  const app = await settings({ address: ' https://signal.example:8443/ ' });
  assert.equal(app.permissions[0].origins[0], 'https://signal.example/*');
  assert.equal(app.writes[0].apiUrl, 'https://signal.example:8443');
  assert.equal(app.writes[0].captureToken, 'test-token');
});
test('denied site permission preserves saved configuration', async () => {
  const app = await settings({ granted: false });
  assert.equal(app.writes.length, 0);
  assert.match(app.element('#status').textContent, /not granted/);
});
for (const address of ['http://remote.example', 'https://user:pass@signal.example', 'https://signal.example/path', 'https://signal.example/?token=x', 'https://signal.example/#x', 'file:///tmp']) {
  test(`rejects invalid server address ${address}`, async () => {
    const app = await settings({ address });
    assert.equal(app.writes.length, 0);
    assert.equal(app.permissions.length, 0);
  });
}
test('local unauthenticated setup still works', async () => {
  const app = await settings({ address: 'http://localhost:8020', token: '' });
  assert.equal(app.writes[0].apiUrl, 'http://localhost:8020');
  assert.equal(app.permissions.length, 0);
});
test('remote settings reject a missing capture token', async () => {
  const app = await settings({ token: '' });
  assert.equal(app.writes.length, 0);
});
