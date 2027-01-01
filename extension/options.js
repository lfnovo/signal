const input = document.querySelector('#api-url');
const tokenInput = document.querySelector('#capture-token');
const button = document.querySelector('button[type="submit"]');
button.disabled = true;
chrome.storage.local.get({ apiUrl: 'http://127.0.0.1:8020', captureToken: '' }).then((saved) => {
  input.value = saved.apiUrl;
  tokenInput.value = saved.captureToken;
  button.disabled = false;
}).catch(() => { document.querySelector('#status').textContent = 'Could not load settings. Reopen this page.'; });
document.querySelector('#options').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.querySelector('#status');
  try {
    const url = new URL(input.value.trim());
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Use an HTTPS address with no path, or local HTTP like http://127.0.0.1:8020.');
    }
    const captureToken = tokenInput.value.trim();
    if (!local && !captureToken) throw new Error('Create a capture token in Signal → Connections and paste it here.');
    // Request only the chosen host, directly from this user gesture.
    const permission = url.protocol === 'https:'
      ? chrome.permissions.request({ origins: [url.protocol + '//' + url.hostname + '/*'] })
      : Promise.resolve(true);
    button.disabled = true;
    if (!await permission) throw new Error('Server access was not granted. Allow access to save this address.');
    await chrome.storage.local.set({ apiUrl: url.origin, captureToken });
    status.textContent = 'Settings saved. You can now save links to Signal.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});
