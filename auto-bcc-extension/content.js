// Auto BCC Me — content script for mail.google.com
// Watches for Gmail compose / reply / forward windows and adds your own
// address to the Bcc field. It runs once per compose window, so if you
// remove the Bcc by hand it will not be added back.

(() => {
  const LOG = (...a) => console.log('[Auto-BCC]', ...a);
  LOG('Content script loaded');

  // Small on-screen notice so you can tell the extension is running without DevTools.
  function showNotice(text) {
    const n = document.createElement('div');
    n.textContent = text;
    Object.assign(n.style, {
      position: 'fixed', bottom: '16px', left: '16px', zIndex: 2147483647,
      background: '#1a73e8', color: '#fff', padding: '8px 14px', borderRadius: '8px',
      font: '13px system-ui, sans-serif', boxShadow: '0 2px 8px rgba(0,0,0,.3)',
    });
    document.documentElement.appendChild(n);
    setTimeout(() => n.remove(), 4000);
  }
  showNotice('Auto BCC Me is running');
  const DEFAULTS = { enabled: true, email: '' };
  const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const MAX_ATTEMPTS = 10;

  let settings = { ...DEFAULTS };
  const handled = new WeakSet();   // message-body elements already processed
  const attempts = new WeakMap();  // body -> number of tries so far

  chrome.storage.sync.get(DEFAULTS, (s) => {
    settings = { ...DEFAULTS, ...s };
    scheduleScan();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const [k, { newValue }] of Object.entries(changes)) settings[k] = newValue;
  });

  // ---------- helpers ----------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const isVisible = (el) => !!el && el.getClientRects().length > 0;

  async function waitFor(fn, timeout = 3000, step = 100) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  // Gmail reacts to mousedown/mouseup more reliably than a bare click().
  function realClick(el) {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function myEmail() {
    const override = (settings.email || '').trim();
    if (override) return override;
    // Gmail's tab title is "Inbox (3) - you@example.com - Gmail"
    const fromTitle = document.title.match(EMAIL_RE);
    if (fromTitle) return fromTitle[0];
    // Fallback: the account avatar button, "Google Account: Name (you@example.com)"
    const acct = document.querySelector('a[aria-label*="@"][href*="accounts.google.com"]');
    const fromAcct = acct?.getAttribute('aria-label')?.match(EMAIL_RE);
    return fromAcct ? fromAcct[0] : null;
  }

  // ---------- Gmail DOM lookups (scoped to one compose window) ----------

  const BCC_INPUT_SEL = [
    'div[name="bcc"] input',
    'input[aria-label^="Bcc" i]:not([type="hidden"])',
    'textarea[name="bcc"]',
  ].join(',');

  const BCC_TOGGLE_SEL = [
    'span[role="link"][aria-label*="Bcc" i]',
    '[data-tooltip*="Bcc" i]',
    'span[aria-label^="Add Bcc" i]',
  ].join(',');

  function findBccInput(root) {
    const all = [...root.querySelectorAll(BCC_INPUT_SEL)];
    return all.find(isVisible) || all[0] || null;
  }

  function findBccToggle(root) {
    const bySel = [...root.querySelectorAll(BCC_TOGGLE_SEL)];
    if (bySel.length) return bySel.find(isVisible) || bySel[0];
    // Last resort: a small element whose text is exactly "Bcc"
    return [...root.querySelectorAll('span, div[role="link"]')]
      .find((el) => el.children.length === 0 && el.textContent.trim() === 'Bcc') || null;
  }

  // Is the address already a recipient (To / Cc / Bcc) in this compose?
  function alreadyRecipient(root, email) {
    const target = email.toLowerCase();
    const containers = root.querySelectorAll('div[name="to"], div[name="cc"], div[name="bcc"]');
    for (const c of containers) {
      for (const chip of c.querySelectorAll('[data-hovercard-id], [email]')) {
        const v = (chip.getAttribute('data-hovercard-id') || chip.getAttribute('email') || '').toLowerCase();
        if (v === target) return true;
      }
    }
    for (const h of root.querySelectorAll('input[type="hidden"][name="to"], input[type="hidden"][name="cc"], input[type="hidden"][name="bcc"]')) {
      if (h.value.toLowerCase().includes(target)) return true;
    }
    return false;
  }

  // Walk up from the message body to the smallest ancestor that also holds
  // the Bcc field or the "Bcc" toggle — that's this compose window.
  function composeRootFor(body) {
    let el = body.parentElement;
    for (let depth = 0; el && depth < 25; depth++, el = el.parentElement) {
      if (el.querySelector(BCC_INPUT_SEL) || el.querySelector(BCC_TOGGLE_SEL)) return el;
    }
    // Fallback: Gmail sometimes doesn't render the Bcc link until the
    // recipients row is clicked. Use the nearest ancestor that holds the
    // recipient fields (or the compose dialog itself).
    el = body.parentElement;
    for (let depth = 0; el && depth < 25; depth++, el = el.parentElement) {
      if (el.matches('[role="dialog"]') ||
          el.querySelector('div[name="to"], input[aria-label*="recipients" i], textarea[name="to"], input[name="to"]')) return el;
    }
    return null;
  }

  // ---------- main logic ----------

  async function addBcc(body, root) {
    const email = myEmail();
    if (!email) { LOG('Could not determine your email address; set it in the extension popup.'); return; }
    if (alreadyRecipient(root, email)) { LOG('Already a recipient, skipping'); return; }

    let input = findBccInput(root);
    if (!isVisible(input) && !findBccToggle(root)) {
      // Recipients row is collapsed (common in replies): click it to expand.
      const summary = root.querySelector('div[name="to"], [aria-label*="recipients" i], .aoD, .oL');
      if (summary) { LOG('Expanding recipients row'); realClick(summary); await sleep(300); input = findBccInput(root); }
    }
    if (!isVisible(input)) {
      const toggle = findBccToggle(root);
      LOG(toggle ? 'Clicking Bcc link' : 'No Bcc link found, trying Cmd/Ctrl+Shift+B');
      if (toggle) {
        realClick(toggle);
      } else {
        // Gmail compose shortcut: Ctrl/Cmd + Shift + B = "Add Bcc recipients"
        const mac = navigator.platform.toUpperCase().includes('MAC');
        body.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'B', code: 'KeyB', keyCode: 66, shiftKey: true,
          metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true,
        }));
      }
      input = await waitFor(() => { const i = findBccInput(root); return isVisible(i) ? i : null; });
    }
    if (!input) { LOG('Bcc field never appeared'); return; }

    const previouslyFocused = document.activeElement;
    input.focus();
    // insertText goes through Gmail's own input handlers; the trailing comma
    // turns the text into a recipient chip.
    if (!document.execCommand('insertText', false, email + ',')) {
      input.value = email + ',';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await sleep(50);
    input.dispatchEvent(new Event('blur', { bubbles: true }));

    // Put the cursor back where Gmail had it (To field for new mail, body for replies).
    if (previouslyFocused && previouslyFocused !== document.body && previouslyFocused.isConnected) {
      previouslyFocused.focus();
    } else {
      input.blur();
    }
    LOG('Added Bcc:', email);
  }

  async function processBody(body) {
    if (handled.has(body)) return;
    const root = composeRootFor(body);
    if (!root) {
      // Compose window may still be rendering; try again on a later scan.
      const n = (attempts.get(body) || 0) + 1;
      attempts.set(body, n);
      if (n >= MAX_ATTEMPTS) { handled.add(body); LOG('Gave up: could not find the compose window around', body); }
      return;
    }
    handled.add(body);
    LOG('Found compose window', root);
    await sleep(300); // let Gmail finish setting up focus, etc.
    try {
      await addBcc(body, root);
    } catch (e) {
      LOG('Error adding Bcc', e);
    }
  }

  function scan() {
    if (!settings.enabled) return;
    const bodies = document.querySelectorAll('div[contenteditable="true"][role="textbox"], div[contenteditable="true"][g_editable="true"], div.editable[contenteditable="true"], div[contenteditable="true"][aria-label*="Message Body" i]');
    bodies.forEach((b) => { if (isVisible(b)) processBody(b); });
  }

  let timer = null;
  function scheduleScan() {
    clearTimeout(timer);
    timer = setTimeout(scan, 400);
  }

  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
})();
