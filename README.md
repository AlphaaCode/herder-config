# Alpha desk: my Herdr config

My setup for the [Herdr](https://herdr.dev) desktop app on Windows. Projects and Claude Code agents sit on the left, the
terminal in the middle, and everything else (images, Discord, WhatsApp, MobaXterm, notes, Git changes) is one key away
on the right.

![The whole window: projects and system meters on the left, a terminal in the middle, the Images panel and the icon rail on the right](images/overview.png)

## Install

```powershell
git clone https://github.com/AlphaaCode/herder-config
cd herder-config
powershell -ExecutionPolicy Bypass -File install.ps1
```

Or download the ZIP and double-click `Install Alpha desk.cmd`.

**Needs:** Windows 10 or 11, [Node.js](https://nodejs.org) and [Git](https://git-scm.com).
[Rust](https://rustup.rs) with the Visual Studio C++ build tools is needed for the web pages and MobaXterm. Without it
those panels stay off and the rest works. Projects open with [Claude Code](https://claude.com/claude-code).

The installer:

1. installs the Herdr desktop app from its official installer, if you don't have it;
2. builds two small helpers from the source in `helper-src`;
3. copies the setup into `%USERPROFILE%\.config\herdr-app` and switches it on.

Run it again after an update. Your project list, notes and own shortcuts are kept, and your first `keys.json` is saved as
`keys.json.bak`. `Ctrl+Shift+L` goes back to Herdr's own layouts.

## The rail

<img src="images/rail.png" width="58" align="right" alt="The icon rail">

| Key | Opens |
|---|---|
| `F6` | Images: every picture that appears in the project, newest first. Drag one onto the terminal to give it to Claude |
| `F7` `F8` `F12` | Instagram, Discord, WhatsApp |
| `F9` | Claude Duet |
| `F5` | MobaXterm, the real program, docked in the window |
| `F1` | Notes: one text file of yours |
| `F3` `F4` | Files, Changes |
| `F10` | Focus: only the terminal |
| `F11` | Switches between green and black glass |
| Lock, Sleep | Locks Windows, puts the PC to sleep |

The same key closes a panel. Drag a panel's edge to resize it; each one remembers its width.

<br clear="right">

![The Images, Notes, Files and Changes panels](images/panels.png)

- **Web pages** are unloaded after 10 minutes out of sight to save memory. You stay signed in.
- **MobaXterm** is only hidden when you close its panel, so SSH sessions keep running. If you close Herdr, it becomes a normal window again.

## The sidebar

- **Projects** in groups, each with a lamp: amber is working, red needs you, green has finished. The first click opens the project with Claude Code.
- **CPU, RAM and GPU** meters. **Free RAM** unloads hidden web pages and asks Windows to take back idle memory. It never closes a program.

## Two looks

![Green glass and black glass side by side](images/looks.png)

## Make it yours

These are in `%USERPROFILE%\.config\herdr-app`:

| To change | Edit |
|---|---|
| Your projects | `mods\alpha-projects\projects.json`, then press `F11` twice |
| Where MobaXterm and your notes file are | `alpha-desk.json`, then run the installer again |
| Colours | `themes\night-desk.json`, `themes\alpha-black.json` |
| Shortcuts | `keys.json` |

To change the web pages, edit their `url` in `layouts\alpha.json` and `layouts\alpha-black.json` in this folder, then run the
installer again.

## Good to know

- Claude Code sessions started from Herdr use this theme, show new pictures in the terminal, and start with
  `--remote-control` so Claude Duet can reach them. To turn that off, remove `--remote-control` from `setup.mjs`, and
  `--remote-control` and `{name}` from `projects.json`. Sessions you start anywhere else are not changed.
- Notes are plain text on your disk. Don't keep passwords in them.
- If a screen ever breaks, `Ctrl+Alt+Shift+Escape` resets Herdr.

## Credits

- The tab row comes from [Herdr](https://github.com/herdrdev/herdr-app)'s `sheet-tabs` mod, under Apache-2.0 ([license](mods/alpha-tabs/LICENSE)).
- The web pages come from the `webview` mod and helper by [Alexander Sacharov](https://github.com/sashasoft90/herdr-app-mods), under MIT ([license](mods/alpha-web/LICENSE)).
- Inspired by [YacineMK/herdr-config](https://github.com/YacineMK/herdr-config).
- Logos are from [Simple Icons](https://simpleicons.org) and belong to their owners.

Everything else is under the [MIT license](LICENSE).
