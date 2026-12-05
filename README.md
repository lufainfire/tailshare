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
  Remove one with its ✕ button, or just restart the server to clear
  everything.

## Requirements

- Node.js 18+
- [Tailscale](https://tailscale.com) installed and logged in on both
  devices (computer + phone), on the same tailnet.

## Setup

Quickest path — this installs dependencies, links the `tailshare` command
(see below) onto your `PATH`, and prints next steps:

```bash
./setup.sh
```

Or do it by hand:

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

### Running it as a background command (`tailshare up` / `down` / `status`)

`bin/tailshare` is a small wrapper that runs the server as a tracked
background process, so you don't need to keep a terminal open:

```bash
ln -s "$(pwd)/bin/tailshare" ~/.local/bin/tailshare   # once, make sure ~/.local/bin is on your PATH
tailshare up        # start it in the background (and show a QR code to pair a device)
tailshare status     # check if it's running + show its addresses
tailshare show       # show the pairing QR code again, any time
tailshare web        # open the web UI in your default browser
tailshare down       # stop it
tailshare restart
tailshare logs       # tail -f its log
tailshare tray        # start the menu bar / system tray app (see below)
tailshare tray-down   # stop it
```

`up` and `show` print a QR code right in the terminal for the Android app's
"Scan QR code" button (see below) — no typing addresses by hand. If
`tailscale serve` is already running for this port (see below), the QR
and connect-info prefer that HTTPS address over the plain Tailscale IP —
dialing an arbitrary app port directly can stall/time out on first contact
on some networks, while `tailscale serve`'s proxy rides on tailscaled's own
already-warm connection and is more consistently reliable.

It figures out its own location (works via the symlink above), so it
doesn't matter where you cloned the repo. State (pid + log) lives in
`~/.local/state/tailshare/`, keyed by port, so running on a different port
(`TAILSHARE_PORT=8080 tailshare up`) never collides with your default
instance.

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
- **Installable on Android** — tailshare is a Progressive Web App: install it
  from Chrome on your phone for a home-screen icon, its own window, and the
  ability to share straight into it from any app's share sheet. See below.

## Installing the Android app (PWA)

Chrome on Android can install tailshare like a native app and register it as
a **share target**, so sharing a photo, file, or link from any app (Photos,
Files, Chrome, etc.) can send it straight into tailshare. Both of these
require a secure (HTTPS) origin — plain `http://<tailscale-ip>:PORT` is
enough for everyday file/text transfer, but not for installing or for
share-to.

1. **Enable Tailscale HTTPS certificates** for your tailnet, once, in the
   [admin console](https://login.tailscale.com/admin/dns) under *HTTPS
   Certificates*.
2. **Expose tailshare over HTTPS** on your computer:
   ```bash
   tailscale serve --bg --https=443 http://localhost:5390
   ```
   This serves tailshare at `https://<your-machine-name>.<your-tailnet>.ts.net`
   to every device on your tailnet, with a certificate your phone already
   trusts — no port number needed. Run `tailscale serve status` to confirm,
   and `tailscale serve --https=443 off` to stop it later.
3. On your **Pixel 9**, open that `https://…ts.net` address in Chrome (the
   "Connect a device" panel in the app shows it, with a QR code, once
   `tailscale serve` is running).
4. Tap **"Install app"** in tailshare's header (or Chrome's menu → *Add to
   Home screen* / *Install app*).
5. From now on, sharing something from any app → **tailshare** sends it
   straight to your computer.

## Native Android app (APK)

There's also a real native Android app in [`android/`](android/) — a Kotlin
app (not the PWA above) that wraps the web UI in a WebView and additionally
registers as a native **share target**, so Android's share sheet can send
files/text to tailshare without needing HTTPS or a PWA install at all.

### Getting the APK

Quickest path — no build tools needed: download the prebuilt APK from this
repo's [latest release](../../releases/latest).

To build it yourself instead (requires a JDK 17+ and the Android SDK —
command-line tools are enough, Android Studio isn't required):

```bash
cd android
./gradlew assembleDebug
```

The debug APK is produced at
`android/app/build/outputs/apk/debug/app-debug.apk`.

### Installing it on your phone

Easiest path: run the tailshare server, upload the APK as a file (e.g. drag
it onto the web UI, or `curl -F "files=@app-debug.apk" http://localhost:5390/api/files`),
then open tailshare on your phone and download it from the item list. Tap
the downloaded file to install — Android will prompt to allow installing
from that source (e.g. Chrome or Files) the first time.

On first launch, the app asks for your tailshare server's address. Rather
than typing it, tap **"Scan QR code"** and point your phone at the QR code
your computer is showing (run `tailshare up` or `tailshare show` to display
one in the terminal, or use "Pair a device" in the web UI) — no HTTPS needed
for the native app. After that, any app's share sheet → **tailshare** sends
straight to your computer.

If the server address is ever wrong or unreachable, the app shows a proper
in-app error (not a browser error page) with buttons to retry or change the
server.

This is a debug build (unsigned release-wise, self-signed debug key) meant
for sideloading on your own device — it isn't intended for the Play Store.

## Menu bar / system tray app (Mac, Windows, Linux)

There's also a small desktop tray app in [`desktop/`](desktop/) — click its
icon for a popup with the pairing QR code and a one-click "Open in
browser," instead of a terminal. It runs in dev mode (no packaged
installer) since that's simpler to set up and keep updated than
maintaining signed installers for three OSes.

```bash
tailshare tray        # installs its dependencies on first run, then starts it
tailshare tray-down    # stop it
```

See [`desktop/README.md`](desktop/README.md) for what the icon does and a
NixOS-specific note (other platforms need nothing extra).

## Security notes

This app has **no authentication** — it relies on Tailscale's network-level
access control (only devices on your tailnet can reach it) as the trust
boundary. Don't expose the port outside your tailnet (e.g. don't forward it
through your router), and don't run it on a device you share with people you
don't want accessing your transferred files.

`tailscale serve` (used above for HTTPS) only serves tailshare to your own
tailnet, same as the plain HTTP address — it does **not** expose it to the
public internet. That would require Tailscale's separate `funnel` feature,
which this setup does not use or need.

## License

MIT
