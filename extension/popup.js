let target;
let captureToken = '';
let base = 'http://127.0.0.1:8020';
async function init() {
  const saved = await chrome.storage.local.get({ apiUrl: base, captureToken: '' });
  base = saved.apiUrl;
  captureToken = saved.captureToken || '';
  document.querySelector('#inbox').href = base;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  target = tab?.url;
  document.querySelector('#title').textContent = tab?.title || 'Current page';
  document.querySelector('#url').textContent = target || '';
  if (!target || !/^https?:\/\//i.test(target)) {
    document.querySelector('#status').textContent = 'Open an HTTP or HTTPS page to save it.';
    return;
  }
  if (base.startsWith('https:') && !captureToken) {
    document.querySelector('#status').textContent = 'Add a capture token in Settings before saving.';
    return;
  }
  document.querySelector('#capture').disabled = false;
}
document.querySelector('#capture').addEventListener('click', async (event) => {
  const button = event.currentTarget || event.target;
  if (button.disabled) return;
  button.disabled = true;
  const status = document.querySelector('#status');
  status.textContent = 'Saving…';
  try {
    const response = await fetch(base + '/api/sources', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(captureToken ? { Authorization: 'Bearer ' + captureToken } : {}) },
      credentials: 'omit', redirect: 'error',
      body: JSON.stringify({ url: target }), signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401 || response.status === 403) throw new Error('Access denied. Check the capture token in Settings, or create a new one in Signal → Connections.');
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Could not save this link.');
    if (!data.source?.id || typeof data.created !== 'boolean') throw new Error('Signal returned an unexpected response. The link was not confirmed saved.');
    status.textContent = data.created ? 'Saved. Future you says thanks.' : 'Already in your stash. Good taste is consistent.';
    button.textContent = '✓ In your stash';
    document.querySelector('#inbox').href = base + '/sources/' + data.source.id;
  } catch (error) {
    status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? (base.startsWith('https:') ? 'Could not reach Signal. Check the server address and site access in Settings.' : 'Signal is offline. Start it with “uv run signal serve” and try again.') : error.message;
    button.disabled = false;
  }
});
init().catch(() => { document.querySelector('#status').textContent = 'Could not read this tab. Reopen the extension and try again.'; });
