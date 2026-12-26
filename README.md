# Auto BCC Me (Gmail)

A small Chrome extension that adds your own address to the **Bcc** of every email you write in Gmail: new messages, replies and forwards.

- Adds a real Gmail recipient chip and checks that Gmail accepted it.
- Uses the Gmail account you're in, or a fixed address you set in the popup.
- Skips messages where you're already a recipient, and removes its own Bcc if you later add yourself to To or Cc.
- If you delete the Bcc from a message, it stays deleted.
- No servers, analytics or extra permissions: it only uses `storage` and runs only on `mail.google.com`.

## Install
1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `auto-bcc-extension` folder.
4. Reload Gmail. A notice in the bottom-left corner confirms the extension is running.

See [`auto-bcc-extension/README.md`](auto-bcc-extension/README.md) for usage and troubleshooting.

## Limitations
It works by reading Gmail's page structure, which Google can change at any time. It has been tested in English-language Gmail in Chrome.

## License
[MIT](LICENSE) © 2026 Henry Fradin
