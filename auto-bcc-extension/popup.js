const DEFAULTS = { enabled: true, email: '' };
const enabledEl = document.getElementById('enabled');
const emailEl = document.getElementById('email');
const statusEl = document.getElementById('status');

chrome.storage.sync.get(DEFAULTS, (s) => {
  enabledEl.checked = s.enabled;
  emailEl.value = s.email;
});

function flash(msg) {
  statusEl.textContent = msg;
  setTimeout(() => (statusEl.textContent = ''), 1500);
}

enabledEl.addEventListener('change', () => {
  chrome.storage.sync.set({ enabled: enabledEl.checked }, () => flash(enabledEl.checked ? 'On' : 'Off'));
});

emailEl.addEventListener('change', () => {
  const v = emailEl.value.trim();
  if (v && !emailEl.checkValidity()) return flash('That doesn’t look like an email address');
  chrome.storage.sync.set({ email: v }, () => flash('Saved'));
});
