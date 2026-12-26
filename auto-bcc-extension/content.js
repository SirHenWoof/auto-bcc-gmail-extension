// Auto BCC Me — content script for mail.google.com
(() => {
  const defaults = { enabled: true, email: '' };
  let settings;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => !!el?.getClientRects().length;
  const debug = message => console.debug('[Auto-BCC]', message);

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
  showNotice('Auto BCC Me ' + chrome.runtime.getManifest().version + ' is running');

  function myEmail() {
    const fixed = settings.email.trim();
    if (fixed) return fixed;
    // A subject can itself contain someone else's address.
    const account = document.querySelector('a[aria-label*="@"][href*="accounts.google.com"]');
    const label = account?.getAttribute('aria-label') || '';
    return label.match(/\(([^\s()<>]+@[^\s()<>]+)\)\s*$/)?.[1] ||
      document.title.match(/ - ([^\s<>]+@[^\s<>]+) - [^-]*$/)?.[1];
  }

  // Only Gmail's message editor. Gemini's "Describe your message" prompt is
  // also a contenteditable textbox, but has none of these markers. Counting it
  // made composeRoot() see two editors in one window and skip the compose.
  const BODY = [
    'div[contenteditable="true"][g_editable="true"]',
    'div.editable[contenteditable="true"]', 'div[contenteditable="true"][aria-label*="Message Body" i]',
  ].join(',');
  const BCC = [
    'div[name="bcc"] input:not([type="hidden"])', 'input[name="bcc"]:not([type="hidden"])',
    'input[aria-label^="Bcc" i]:not([type="hidden"])', 'textarea[name="bcc"]',
  ].join(',');
  const TOGGLE = '[role="link"][aria-label*="Bcc" i],[data-tooltip*="Add Bcc" i],span[aria-label^="Add Bcc" i]';
  const SUMMARY = '[aria-label="Recipients" i], [aria-label="Edit recipients" i], .aoD, .oL';
  const TO = 'div[name="to"],input[name="to"],textarea[name="to"],input[aria-label^="To recipients" i]';
  const firstVisible = (root, selector) => [...root.querySelectorAll(selector)]
    .find(el => visible(el) && !el.closest(BODY));

  function composeRoot(body) {
    // Stop at this editor's own recipient row, including when it is collapsed.
    // Never borrow another compose window's visible Bcc toggle.
    for (let el = body.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.querySelectorAll(BODY).length > 1) return null;
      if (el.matches('[role="dialog"]') || el.querySelector([TO, BCC, TOGGLE, SUMMARY].join(','))) return el;
      if (el.matches('[role="main"]')) break;
    }
    return null;
  }

  const same = (a, b) => a?.trim().toLowerCase() === b.toLowerCase();
  const ADDRESS = '[data-hovercard-id],[data-hovercard-email],[data-email],[email]';
  function matchesAddress(el, email) {
    return ['data-hovercard-id', 'data-hovercard-email', 'data-email', 'email']
      .some(attr => same(el.getAttribute(attr), email));
  }

  function findChip(root, field, email) {
    for (const row of root.querySelectorAll('div[name="' + field + '"]')) {
      if (row.closest(BODY)) continue;
      // Gmail's search field and its suggestion popup can both be listboxes.
      // A suggestion in a separate list is not a committed recipient.
      for (const chip of row.querySelectorAll(ADDRESS)) {
        const list = chip.closest('[role="listbox"]');
        if (list && !list.querySelector('input:not([type="hidden"]),textarea')) continue;
        if (matchesAddress(chip, email)) return chip;
      }
    }
  }

  function alreadyRecipient(root, email) {
    for (const field of ['to', 'cc', 'bcc']) {
      if (findChip(root, field, email)) return true;
      for (const entry of root.querySelectorAll('input[type="hidden"][name="' + field + '"]')) {
        if (entry.closest(BODY)) continue;
        // Match whole mailboxes, including Gmail's "Display Name <address>" form.
        if (entry.value.split(/[,;]/).some(part => same(part.match(/<([^<>]+)>/)?.[1] || part, email))) return true;
      }
    }
    return false;
  }

  function click(el) {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  // Only Gmail's committed PeopleKit options can trigger automatic removal.
  // Never search for a replacement Bcc by address. A new node belongs to the user.
  const OPTION = '[role="option"][data-hovercard-id]';
  function watchDuplicate(root, body, chip, email) {
    const row = chip.closest('div[name="bcc"]');
    const remove = chip.querySelector('.afX');
    if (!row || !chip.matches(OPTION) || remove?.closest(OPTION) !== chip ||
        !same(chip.getAttribute('data-hovercard-id'), email)) return;
    const observer = new MutationObserver(records => {
      const retired = records.some(change =>
        (change.type === 'attributes' && change.target === chip &&
          change.oldValue !== chip.getAttribute('data-hovercard-id')) ||
        [...change.removedNodes].some(node => node === chip || node.contains(chip)));
      if (retired || !settings.enabled || !root.contains(body) || !root.contains(row) ||
          chip.closest('div[name="bcc"]') !== row || remove.closest(OPTION) !== chip ||
          !same(chip.getAttribute('data-hovercard-id'), email)) {
        observer.disconnect();
        return;
      }
      const duplicate = ['to', 'cc'].some(field => {
        const other = findChip(root, field, email);
        return other?.matches(OPTION) && other.querySelector('.afX')?.closest(OPTION) === other &&
          same(other.getAttribute('data-hovercard-id'), email);
      });
      if (!duplicate) return;
      observer.disconnect();
      // Use the original chip's own X so Gmail updates its recipient model.
      const before = document.activeElement;
      const editor = row.querySelector('input:not([type="hidden"]),textarea');
      const textField = before instanceof HTMLInputElement || before instanceof HTMLTextAreaElement;
      const value = textField ? before.value : null;
      const start = textField ? before.selectionStart : null;
      const end = textField ? before.selectionEnd : null;
      const direction = textField ? before.selectionDirection : null;
      click(remove);
      // Gmail's X can synchronously move focus into Bcc. Undo only that
      // specific move, in the same task. Never replay text or refocus later.
      if (editor && document.activeElement === editor && before !== editor &&
          root.contains(before) && !row.contains(before) && visible(before)) {
        before.focus({ preventScroll: true });
        if (start !== null && document.activeElement === before && before.value === value) {
          before.setSelectionRange(start, end, direction);
        }
      }
      setTimeout(() => {
        if (chip.isConnected && row.contains(chip) && same(chip.getAttribute('data-hovercard-id'), email)) {
          showNotice('The same address is also in Bcc. Please check the recipients.');
        }
      }, 500);
    });
    observer.observe(root, {
      subtree: true, childList: true, attributeFilter: ['data-hovercard-id'], attributeOldValue: true,
    });
  }

  async function openBcc(root, body, active) {
    let expanded = false;
    let toggled = false;
    for (let i = 0; i < 30 && active(); i++) {
      const input = firstVisible(root, BCC);
      if (input) return input;
      const toggle = firstVisible(root, TOGGLE);
      const summary = firstVisible(root, SUMMARY);
      if (toggle && !toggled) {
        toggled = true;
        click(toggle);
      } else if (!toggled && summary && !expanded) {
        expanded = true;
        click(summary);
      } else if (!toggled && i === 6) {
        const mac = /Mac/i.test(navigator.platform);
        body.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'B', code: 'KeyB', keyCode: 66, shiftKey: true,
          metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true,
        }));
      }
      await sleep(100);
    }
  }

  function setText(input, value) {
    input.value = value;
    input.dispatchEvent(new InputEvent('input', {
      bubbles: true, composed: true, data: value || null,
      inputType: value ? 'insertText' : 'deleteContentBackward',
    }));
  }

  function exactSuggestion(input, email) {
    const selectedId = input.getAttribute('aria-activedescendant');
    const popupId = input.getAttribute('aria-controls') || input.getAttribute('aria-owns');
    const selected = selectedId && document.getElementById(selectedId);
    const popup = popupId && document.getElementById(popupId);
    const options = popup ? [...popup.querySelectorAll('[role="option"]')] : [];
    if (selected?.matches('[role="option"]')) options.unshift(selected);
    return options.find(option => visible(option) && !option.contains(input) &&
      (matchesAddress(option, email) ||
       [...option.querySelectorAll(ADDRESS)].some(el => matchesAddress(el, email)) ||
       option.innerText.split(/\s+/).some(part => same(part, email))));
  }

  async function commit(root, body, input, email, active) {
    if (input.value || input.disabled || input.readOnly) return false;
    input.focus({ preventScroll: true });
    const focused = () => active() && input === document.activeElement && visible(input);
    if (!focused() || input.value || alreadyRecipient(root, email)) return false;

    // Commit the literal mailbox before asynchronous suggestions can highlight
    // another contact. Never send an Enter event to the body or a send button.
    const existing = new Set(root.querySelectorAll('div[name="bcc"] [role="option"]'));
    setText(input, email);
    if (focused() && same(input.value, email) && !alreadyRecipient(root, email) &&
        !input.getAttribute('aria-activedescendant') && input.getAttribute('aria-expanded') !== 'true') {
      for (const type of ['keydown', 'keyup']) {
        if (!focused()) break;
        input.dispatchEvent(new KeyboardEvent(type, {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
        }));
      }
    }

    let clicked = false;
    for (let i = 0; i < 30 && active(); i++) {
      // Only the Bcc row counts. Neither pending text, a suggestion, nor a
      // matching To/Cc recipient is proof that Gmail committed the Bcc.
      const chip = findChip(root, 'bcc', email);
      if (chip && !input.value.trim()) {
        if (!existing.has(chip)) watchDuplicate(root, body, chip, email);
        return true;
      }
      if (i >= 3 && !clicked && focused() && same(input.value, email) && !alreadyRecipient(root, email)) {
        const match = exactSuggestion(input, email);
        if (match) {
          clicked = true;
          click(match);
        }
      }
      await sleep(80);
    }
    // Remove only our own uncommitted text. Never erase user input.
    if (focused() && input.value === email) setText(input, '');
    return false;
  }

  // Reserve a compose while work is pending. Keep successful, skipped, and
  // failed attempts separate, but never reinsert after the user removes a chip.
  const states = new WeakMap();
  const pending = new WeakSet();
  async function process(body) {
    if (pending.has(body) || states.has(body)) return;
    pending.add(body);
    await sleep(300);
    pending.delete(body);
    if (!settings.enabled || !visible(body)) return;
    const root = composeRoot(body);
    if (!root || states.has(root)) return;
    const email = myEmail();
    if (!email) return debug('No account found. Check the fixed address setting.');
    function finish(state) {
      states.set(root, state);
      states.set(body, state);
      debug(state);
    }
    if (alreadyRecipient(root, email)) return finish('Already a recipient');
    finish('Checking Bcc');
    const previous = document.activeElement;
    let interrupted = false;
    const stop = e => { if (e.isTrusted) interrupted = true; };
    const active = () => !interrupted && settings.enabled && myEmail() === email &&
      root.contains(body) && visible(body);
    let input;
    // Synthetic events from this script do not cancel its own operation.
    const events = ['pointerdown', 'keydown', 'beforeinput'];
    events.forEach(type => document.addEventListener(type, stop, true));
    try {
      input = await openBcc(root, body, active);
      if (!active()) return finish('Stopped during compose');
      if (alreadyRecipient(root, email)) return finish('Already a recipient');
      if (input?.value) return finish('Left existing Bcc text alone');
      if (input && await commit(root, body, input, email, active)) return finish('Verified Bcc chip');
      if (!active()) return finish('Stopped during compose');
      finish('No verified Bcc chip');
      showNotice('Auto BCC Me could not confirm Bcc. Check recipients before sending.');
    } catch {
      finish('Bcc setup failed');
      if (active()) showNotice('Auto BCC Me could not confirm Bcc. Check recipients before sending.');
    } finally {
      events.forEach(type => document.removeEventListener(type, stop, true));
      if (!interrupted && input && document.activeElement === input && previous !== input) {
        if (previous && previous !== document.body && visible(previous)) previous.focus({ preventScroll: true });
        else input.blur();
      }
    }
  }

  let timer;
  function scheduleScan() {
    if (!settings?.enabled || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!settings.enabled) return;
      document.querySelectorAll(BODY).forEach(body => { if (visible(body)) process(body); });
    }, 200);
  }
  chrome.storage.sync.get(defaults, saved => {
    settings = { ...defaults, ...saved };
    scheduleScan();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !settings) return;
    for (const key of Object.keys(defaults)) {
      if (changes[key]) settings[key] = changes[key].newValue ?? defaults[key];
    }
    scheduleScan();
  });
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
})();
