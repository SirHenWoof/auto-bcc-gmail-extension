# Auto BCC Me (Gmail)

A Chrome extension that adds your own address to the **Bcc** field of every email you write in Gmail: new messages, replies and forwards.

## Install
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `auto-bcc-extension` folder.
4. Reload any open Gmail tabs.

## Use
- Open a compose, reply or forward window. Your address shows up in Bcc after about half a second.
- To skip it for one email, delete the Bcc chip. The extension won't add it back to that message.
- Click the extension icon to turn it on or off, or to set a fixed Bcc address. If you leave the address blank, it uses the Gmail account in the current tab.

## Troubleshooting
Gmail changes its page structure from time to time. If the Bcc stops appearing, open DevTools (Cmd+Opt+J) on Gmail, set the log level to **Verbose**, and look for lines that start with `[Auto-BCC]`.
