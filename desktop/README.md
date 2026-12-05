# tailshare tray

A menu bar / system tray companion for tailshare. Click the icon for a
small popup showing the pairing QR code and an "Open in browser" button —
no need to open a terminal to pair a new device or jump to the web UI.

It manages the real tailshare server as a child process, using the same
pid/log file convention as `bin/tailshare` (`~/.local/state/tailshare/`),
so `tailshare status`/`down` from a terminal and this app see and can
control the same running instance.

## Running it

Easiest path — from anywhere, via the CLI:

```bash
tailshare tray        # installs dependencies on first run, then starts it
tailshare tray-down    # stop it
```

This picks the right launch method for your platform automatically
(including the NixOS wrapper below).

Or run it directly:

```bash
cd desktop
npm install
npm start
```

**On NixOS**, Electron's prebuilt binary needs libraries NixOS doesn't put
on the standard paths. Use the included wrapper instead of `npm start`:

```bash
./run-nixos.sh
```

(First run takes a little longer while it fetches the needed libraries via
`nix build`; it caches like any other nix build after that. `tailshare tray`
detects NixOS and uses this automatically.)

## What the tray icon does

**On macOS and Windows**, left click toggles the popup (QR code, pairing
address, "Open in browser", server status with a start/stop toggle, and a
quit link); right click shows a small menu.

**On Linux**, any click shows a menu instead — AppIndicator (the protocol
Electron uses for Linux tray icons, what shows up in GNOME/KDE/Waybar's
tray) has no separate "click" signal at all, by design; it only supports
showing a menu, regardless of which mouse button you use. Pick **"Show
pairing QR"** from that menu to get the same popup.

Quitting the tray app does **not** stop the tailshare server if it was
already running — they're managed independently, same as the CLI's
`up`/`down`. Use the popup's "Stop server" if you want both stopped.

## Tiling window manager note (Hyprland, i3, sway, …)

The popup is a plain frameless window positioned near the tray icon (or
near your cursor, on Linux tray implementations that don't report real
icon bounds). Tiling window managers may tile it into your layout instead
of floating it where it's positioned. If that happens, add a float rule
for it — on Hyprland, for example:

```
windowrulev2 = float, class:^(tailshare-tray)$
```

## Packaging into an installable app

This currently runs in "dev mode" (`npm start` / `electron .`), which is
enough to use day-to-day. Turning it into a double-clickable `.app`/`.exe`/
AppImage would use `electron-builder` or `electron-forge` — not set up
here yet, since it adds real per-OS complexity (code signing on macOS to
avoid a Gatekeeper warning, an installer config on Windows, etc.). Happy
to add it if you want a proper installer.
