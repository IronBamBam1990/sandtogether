# SandTogether — Co-op Multiplayer mod for Sandustry

[简体中文](README.zh-CN.md)

**Author: Kamil Padula** · Contributors: **Depator**, **Knight-HD**, **Qustux**, **dotNine**, **DwoaC**, **Cr0ss0vr**, **TCentraL**, **UwUDev** · [Steam Workshop page](https://steamcommunity.com/sharedfiles/filedetails/?id=3784750764)

> Sandustry **0.6.0 / 0.6.1** support was contributed by **Depator** (PRs #22, #23, #24, #28, #29) and integrated and verified on the real 0.6.1 build by **Knight-HD**.

Play [Sandustry](https://store.steampowered.com/app/2764460/Sandustry/) together over the internet — no server, no port forwarding. Steam friend invites (or LAN), up to 4 players, one shared live world: digging, fluids, building, tools, resources and story progression synchronized. Steam achievements keep working.

> ⚠️ This mod patches the game files (`bundle.js`). Expect breakage after game updates until the anchors in `src/patches.json` are re-matched.

## For players

Subscribe on the Workshop (or download this repository: Code → Download ZIP), then run `install.bat` (Windows), `install.command` (macOS) or `install-linux.sh` (Linux, experimental) from the `dist-package` folder (or the Workshop mod folder) **once**. After a Workshop install the mod updates itself at every game launch from the Workshop folder. Full instructions: [README (EN)](dist-package/README.md) / [INSTRUKCJA (PL)](dist-package/INSTRUKCJA.md) / [简体中文](dist-package/README.zh-CN.md).

After every **game** update Steam restores `app.asar`: run the installer again.

## Game versions

All players must run the **same game version and the same mod version**.

| Mod version | Game version |
|-------------|--------------|
| **v0.9.292-beta** (current, Workshop) | **0.6.1** (default Steam branch). 0.6.0 and 0.5.7 anchors are kept; 0.5.2-0.5.6 still install, minus the newest extras |
| v0.9.287-beta | 0.5.7 |
| [v0.9.161-beta](https://github.com/IronBamBam1990/sandtogether/archive/refs/tags/v0.9.161-beta.zip) | 0.5.2 |

## Architecture (for contributors)

The game is an Electron app; the simulation is non-deterministic (83× `Math.random` in physics, work-stealing scheduler), so lockstep is impossible. SandTogether is **host-authoritative**:

- **Host** runs the only real simulation and streams the world to clients: dirty 40×40 chunks of `mapData` (RGBA) + `wallData` + `shadowMap` + `authorization` + `sim.cellIds` (collision) + element types, 12 B/cell, **row-delta encoded** (per-row FNV hashes → only changed 40-cell rows are sent, protocol v5), deflate-compressed, prioritized around player positions (fast lane) with a starvation-free FIFO for the rest; fully fogged chunks are skipped until revealed.
- **Client** simulation is paused (manager opcode `SetPaused`); rendering stays alive and reads the mirrored buffers every frame. A re-pause heartbeat protects against the game's own unpause paths (ESC menu).
- **Client actions** (dig, build, demolish, move, vacuum, grabber, flamethrower, cryoblaster, spray, guns…) are captured via small string-patches in `bundle.js` (see `src/patches.json`, multi-version anchor variants) plus game event hooks, forwarded to the host, replayed there authoritatively, and confirmed back through the world stream.
- **Transports**: Steam P2P (lobbies, invites, `+connect_lobby`, lobby-ID clipboard join) and a dependency-free WebSocket (LAN), both with auto-reconnect. Networking lives in the Electron main process (`src/st-main.js`) because the renderer reloads between scenes.
- **Shared progression**: research/upgrade pool, tech tree, story steps, critter collection and factory-process counters are host-authoritative and synced at 1 Hz; client purchases forward the real cost (resource diff) for the host to deduct.
- **Auto-update**: at every game launch `st-main.js` compares the mod version in the Steam Workshop folder with the installed one; a newer Workshop copy is installed (files + bundle patches) and the game relaunches once. The author's newer local build is never downgraded.

### Repo layout

| Path | What |
|------|------|
| `src/sandtogether.js` | The mod (renderer side): HUD, world sync, action forwarding/replay, player models, i18n EN/PL/zh-CN |
| `src/st-main.js` | Electron main-process side: Steam P2P + WebSocket transports, invites, relays |
| `src/patches.json` | Anchor/patched string pairs applied to the game's `bundle.js` (+ per-game-version variants); each entry has a stable `id` |
| `src/st-patch-engine.js` | The one patch engine every installer and the auto-updater use: first unique literal variant, FH-alias rewrite, wildcard fallback, syntax guard, hook manifest |
| `src/st-preload-append.js` | Preload bridge (`sandtogetherNet`) |
| `src/patch.js` | Node-based patcher: `node src/patch.js <resources/app>` (all installers run it) |
| `src/check-anchors.js` | Checks `patches.json` against game builds: `node src/check-anchors.js [--wildcard] [--emit] <bundle.js, app folder or folder of builds>` |
| `tools/sync-dist.js` | Regenerates `dist-package/src` and `workshop/content` from `src` (`--check` for CI) |
| `tools/test/` | Unit tests: `node --test "tools/test/*.test.js"` (`ST_GAME_VERSIONS=<dir>` adds the real-bundle check) |
| `dist-package/` | What players get: installers (no Node needed) + docs. Generated parts: run `tools/sync-dist.js` |
| `src/publish-workshop.js` | Steam Workshop publisher (uses the game's bundled steamworks.js; set `SANDUSTRY_DIR`) |
| `BUNDLE_MAP.md`, `WORKERS_MAP.md`, `COOP_PLAN.md`, `RECON.md`, `CHANGELOG.md` | Reverse-engineering notes, architecture plan & full changelog |

### Dev loop

1. Install the mod into your game once (`dist-package/install.bat`; macOS: `dist-package/install.command`; Linux: `dist-package/install-linux.sh` — the Unix installers need no Node, they run on the game's own Electron via `ELECTRON_RUN_AS_NODE`).
2. Edit `src/sandtogether.js`, then copy it to `<game>/resources/app/dist/js/sandtogether.js` and restart the game (bundle patches only need re-applying when `patches.json` changes). Before committing, run `node tools/sync-dist.js` and the tests.
3. Two-instance local testing: launch a second copy with `--st-userdata=<dir>` (bypasses the single-instance lock; any `--st-*` arg does) and use `Host LAN` / `Join LAN` with the host's join address `127.0.0.1:27777/<code>`. `--st-autotest=host` / `--st-autotest=join` connect the two copies without a code.
4. Logs: `%APPDATA%\Sandustry\logs\main.log` (macOS: `~/Library/Logs/Sandustry/main.log`) — everything the mod does is tagged `[SandTogether]`. Repeated log lines are rate-limited per tag; `SandTogether._logAll = true` in the devtools console lifts that for a test.
5. Game update: `node src/check-anchors.js --emit <new build>` lists what still matches and prints auto-adapted variants to review and add to `patches.json` (newest variant first).

### Contributing

PRs welcome. Keep changes host-authoritative (clients must never mutate the shared world locally except through the confirmed-mirror pattern), keep `patches.json` anchors unique-in-bundle, and note game-build compatibility in your PR. Bug reports: attach both players' `main.log`.

## License

[MIT](LICENSE) © Kamil Padula and contributors
