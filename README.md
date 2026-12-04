# tailshare

A tiny self-hosted web app for sending files, folders, and passcodes/text
between your own devices (e.g. computer ↔ phone) over your
[Tailscale](https://tailscale.com) network. No accounts, no cloud storage —
your data stays on whichever machine runs the server, just like AirDrop but
over your tailnet and from any browser.

## How it works

- Run the server on one device (your computer). It binds to all network
  interfaces, so it's reachable from any other device on the same tailnet.
- Open the same page on your phone's browser (scan the QR code shown in the
  "Connect a device" panel, or type the Tailscale address shown there).
- Whatever you upload, paste, or drop on either device shows up instantly on
  both, over a live WebSocket connection — download files/folders, or tap
  to copy text/passcodes.
- Items live only in memory + a local `data/` folder on the host machine.
  Delete them with the ✕ button, or just restart the server to clear
  everything.

## Requirements

- Node.js 18+
- [Tailscale](https://tailscale.com) installed and logged in on both
  devices (computer + phone), on the same tailnet.

## Setup

```bash
npm install
npm start
```

The server prints the address(es) to open, e.g.:

```
tailshare listening on port 5390
  [Tailscale] http://100.x.y.z:5390
```

On your computer, open that URL (or `http://localhost:5390`). On your
phone, open the **same Tailscale URL** in its browser — as long as both
devices are on your tailnet, it'll connect directly, no port forwarding or
public exposure needed.

Tip: click **"Connect a device"** in the UI to see a QR code for the
Tailscale URL — scan it with your phone's camera to open the page instantly
instead of typing the IP.

### Change the port

```bash
PORT=8080 npm start
```

## Features

- **Files** — drag & drop or pick one or more files; download them from the
  other device with one tap.
- **Folders** — drag a folder onto the page, or use "Choose folder" (folder
  picking works in desktop browsers and most Android browsers; iOS Safari
  can only pick individual files, not whole folders). Folders are zipped on
  download.
- **Text / passcodes** — paste a Wi-Fi password, a link, a code, or any
  short text and share it; the receiving device can tap to copy.
- **Live sync** — all connected devices see new items appear immediately via
  WebSocket, no refresh needed.

## Security notes

This app has **no authentication** — it relies on Tailscale's network-level
access control (only devices on your tailnet can reach it) as the trust
boundary. Don't expose the port outside your tailnet (e.g. don't forward it
through your router), and don't run it on a device you share with people you
don't want accessing your transferred files.

## License

MIT
