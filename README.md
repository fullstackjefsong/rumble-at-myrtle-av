# Rumble at Myrtle Av Station

*No fear. No stunt doubles. No MetroCard.*

A kung fu fork of [Capybarant](https://github.com/fullstackjefsong/capybarant) / [Lofilorant](https://github.com/fullstackjefsong/lofilorant): the same Valorant-style movement and controls, now on the elevated Myrtle Av / Broadway junction in Brooklyn, where the J, M and Z split under the abandoned upper trackway. You're a nameless martial artist in a yellow jumpsuit with black stripes; your arsenal is nunchucks, firecrackers and your fists. Single-player, offline-capable PWA.

**Dedicated to Jacky Liang. RIP, brother...**

## Install (Windows 10/11)

1. Download **RumbleMyrtle-Setup.exe** from the [latest release](https://github.com/fullstackjefsong/rumble-at-myrtle-av/releases/latest).
2. Run it. If SmartScreen shows "Windows protected your PC", click **More info → Run anyway** (the installer isn't code-signed).
3. Click through the setup wizard. No admin rights needed. It installs to `%LOCALAPPDATA%\Programs\RumbleMyrtle` and adds Start menu and (optionally) desktop shortcuts.

Launching opens the game in its own window (Microsoft Edge app mode, falling back to Chrome or your default browser) served from a tiny local server (`127.0.0.1:41799`, no network access needed). Closing the game window quits the game within a few seconds; you can also right-click the tray icon → **Quit**. In game, **Esc** pauses and frees the mouse; press **Esc** again to leave fullscreen. Uninstall from **Settings → Apps**.

## Develop

```
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
npm run preview    # serve dist/ (PWA/service worker active)
npm run installer  # build + package release\RumbleMyrtle-Setup.exe (needs Inno Setup 6: winget install JRSoftware.InnoSetup)
```

Pushing a `v*` tag builds the installer on GitHub Actions and attaches it to a release.

## Controls (Valorant defaults, rebindable in Settings > Controls)

| Action | Key | Action | Key |
| --- | --- | --- | --- |
| Move | W A S D | Fire | Left Mouse |
| Walk (silent) | Left Shift | Alt fire | Right Mouse (Nunchucks focus / Fists one-inch punch) |
| Crouch | Left Ctrl | Reload | R |
| Jump | Space | Primary / Secondary / Melee | 1 / 2 / 3 |
| Scoreboard | Tab | Next / Prev weapon | Wheel Down / Wheel Up |
| Inspect | Y | Pause | Esc |

Play goes fullscreen with Keyboard Lock (Chromium) so Ctrl-combos like Ctrl+W can't close the tab mid-crouch. Mobile shows touch controls automatically.

## Features

- **Weapons:** **Nunchucks** (auto, aimed with the crosshair, never reload: within 4 m they **whip** the free stick straight into the target for instant damage; farther out (up to 35 m) they **fly out spinning like a boomerang**, strike and return to your hand, with no new throw until you catch them; head 150 / body 40 / legs 30; right-click focuses), **Firecrackers** (3 lobbed strings per load; each bursts for area damage: 160 at the blast falling off to 35 at 4.5 m, blocked by walls, can drop several thugs at once), **Fists** (melee, no reload, fastest run speed). Switching plays a flair: nunchucks twirl and snap, fists crack knuckles.
- **Kung fu fists:** hold left = lightning **chain-punch flurry** (~12 punches/s, 25 each, alternating fists with speed lines, an "a-ta-ta-ta" chant and a "Hwa!" finisher), right = coiled **one-inch punch** (120, shockwave + camera lurch). Damage doubles from behind or on an unaware thug, so a one-inch punch from behind = instant **SNEAK ATTACK**. Fist KOs heal +50 HP. Hits come with Hong Kong-movie thwacks and a "Wa-taaah!" kiai.
- **Thugs:** retro 80s/90s NYC street crews in a rotating mix of Black, white and brown skin tones, with beanies, du-rags, caps, mohawks, shades and gold chains; 5 by default (1–20 in Settings › Match). Two in five are the **Myrtle Queens**: a female crew with ponytails, buns or bandanas, hoop earrings and their own taunts. Thugs talk trash in plain, TTS-friendly street lines, using five male and three female pre-recorded neural voices (mp3s in `public/voice`, work offline) with subtitles; toggle in Settings › Audio.
  - **Peaceful (default):** they never hurt you, but they harass you, run up and **pick your pocket** (you start with $100), then bolt and hide. KO the thief to get your cash back.
  - **Attack Mode** (Settings › Match): they jump you and throw bottles, with three personalities: *aggressors* rush, *hiders* hold cover behind the el columns and peek, *patrollers* roam.
- **Myrtle Av Station (default theme):** asphalt, Brooklyn brick, green steel el columns (real cover), the J/M/Z deck overhead with a parked J train, and the abandoned, weed-grown upper trackway. Gray Box, Desert, Neon, Arctic, Jungle and Random are still in Settings › Video.
- **Stealth:** running footsteps (14 m), landings (10 m) and attacks (40 m) alert thugs. Shift-walk and crouch are silent.
- **Randomize:** each game generates a seeded, point-symmetric map with new spawns (toggle off for the fixed Classic map).
- **Settings:** sensitivity, scoped multiplier, invert, hold/toggle walk & crouch, key binds, full Valorant crosshair editor with profile codes, enemy highlight color, tracers, render scale, FPS, volume, trash talk, mode, attack mode, difficulty, thug count, match length.
- **SFX:** synthesized (only the thug voices are recorded clips): nunchuck whooshes, cracks and boomerang whirs, firecracker crackle, kung fu punches, kiai, bottle smashes, pickpocket swipes, cash-register cha-ching, KO grunts. No music.
- **Title:** a "Rumble"-style 90s action poster: a red sunset behind the el, the hero mid flying kick, and a dedication to Jacky Liang.

Stack: Vite + TypeScript + Three.js + Rapier (kinematic character controllers) + vite-plugin-pwa. No UI framework.

| File | Role |
| --- | --- |
| `src/engine/input.ts` | action binds, pointer lock, fullscreen keyboard lock, touch |
| `src/engine/player.ts` | movement: accel, friction, counter-strafe, jump, crouch |
| `src/engine/weapons.ts` | Arsenal: Nunchucks, Firecrackers (splash), Fists; recoil, spread, viewmodels |
| `src/engine/physics.ts` | Rapier world, character controller, raycasts |
| `src/engine/audio.ts` | synthesized SFX (no audio files) |
| `src/engine/fx.ts` | chi strikes, firecrackers, bottles, blasts |
| `src/game/thug.ts` | blocky fighter model for thugs and the hero (meshes = hitboxes) |
| `src/game/arena.ts` | Classic layout + seeded random maps, el structure, waypoints, cover spots, spawns |
| `src/game/themes.ts` | world themes with procedural canvas textures |
| `src/game/bots.ts` | steering-behavior thugs: pickpocket/flee, aggressor/hider/patroller, trash talk, respawn |
| `src/game/scoring.ts` | K/D, HS%, accuracy, streak, wallet |
| `src/ui/hud.ts` | in-game HUD, kill feed, scoreboard |
| `src/ui/menu.ts` | splash, title, pause, results, settings UI |
| `src/ui/settings.ts` | settings model, binds, crosshair codes |
| `src/ui/crosshair.ts` | Valorant-style crosshair renderer |
| `src/ui/title.ts` | 3D title-screen hero in a flying kick |

Damage: head 150, body 40, legs 30 vs 150 HP. Thug bottles are hit-chance rolls tuned per difficulty in `bots.ts`.
