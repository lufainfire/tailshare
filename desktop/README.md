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

**On macOS and Windows**: left click opens tailshare in your browser;
right click shows a menu (Open tailshare / Show pairing QR / Quit).

**On Linux**: any click shows that same menu — AppIndicator (the protocol
Electron uses for Linux tray icons, what shows up in GNOME/KDE/Waybar's
tray) has no separate "click" signal at all, by design; it only supports
showing a menu, regardless of which mouse button you use. Pick **"Open
tailshare"** (first item) to go straight to the browser, or **"Show
pairing QR"** for the popup.

Quitting the tray app does **not** stop the tailshare server if it was
already running — they're managed independently, same as the CLI's
`up`/`down`. Use the popup's "Stop server" if you want both stopped.

The popup stays open until you dismiss it yourself (click the tray icon's
menu item again) — on Linux it deliberately does **not** close when your
cursor merely leaves it. Most Linux window managers (Hyprland, i3, sway,
bspwm, …) default to focus-follows-mouse, which would otherwise close it
the instant you looked away from it, before you could scan the code.

## Tiling window manager note (Hyprland, i3, sway, …)

The popup window sets the `toolbar` window-type hint on Linux, which most
tiling window managers (Hyprland included — verified) auto-float instead
of tiling into the layout. If your WM doesn't respect that and the popup
still gets tiled away instead of appearing where expected, add an
explicit float rule — on Hyprland, for example:

```
windowrulev2 = float, class:^(tailshare-tray)$
```

### Multi-monitor placement

On Linux, the popup doesn't try to anchor near the tray icon's own monitor
(if your panel/tray lives on a screen you're not actively using, cursor
position right after clicking it isn't a reliable signal of where you're
looking — verified this directly on a laptop+external-monitor setup). On
Hyprland it asks `hyprctl` which monitor currently has focus and shows the
popup in that monitor's top-right corner; on other Linux desktops it falls
back to the display nearest your cursor.

## Packaging into an installable app

This currently runs in "dev mode" (`npm start` / `electron .`), which is
enough to use day-to-day. Turning it into a double-clickable `.app`/`.exe`/
AppImage would use `electron-builder` or `electron-forge` — not set up
here yet, since it adds real per-OS complexity (code signing on macOS to
avoid a Gatekeeper warning, an installer config on Windows, etc.). Happy
to add it if you want a proper installer.
