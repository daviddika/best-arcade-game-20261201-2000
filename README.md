# Neon Vault Arcade

[![make.fun · best-arcade-game-20261201-2000](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![rank](https://make.fun/badge/best-arcade-game-20261201-2000/daviddika/best-arcade-game-20261201-2000/rank.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/daviddika/best-arcade-game-20261201-2000/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)

Neon Vault Arcade is a neon arcade cabinet in the browser: pilot the Volt Runner, a small ship in a 1280×720 grid arena, through three modes that share one progression system — coins buy upgrades, elite kills drop relics, and a combo meter multiplies everything you score. All art is drawn in canvas code and all sound is synthesized with WebAudio, so the whole game runs offline from static files with no assets to download and no network requests at all.

## How to play

Open `game/index.html` in a desktop browser, or serve the repo locally with `node --experimental-strip-types serve.ts` and visit `http://localhost:8080/`.

**Controls:** Arrow keys / WASD to move, hold Space to fire (shots track the mouse when you move it), P to pause, M to mute, H for help, 1–8 to buy upgrades in the shop, Enter/Space to confirm and play again.

**The three modes:** Wave Survival throws endless waves of drifters, weavers, dashers and worse at you — clear a wave to open the shop, then face the next one, faster and denser, with mini-boss tankers on the milestone waves. Time-Attack Chase gives you 90 seconds on the clock and a sweeper wall advancing from the left: grab golden orbs for big score while you outrun it. Boss Rush is three guardians back to back — MAGNA-COIL, HEXA-QUEEN and VOID-KEEPER — with an intermission heal and shop between each one.

**Progression:** destroyed enemies drop coins, coins buy eight upgrades in the between-wave shop (rapid-fire, heavy rounds, thrusters, shield plating, magnet coil, split shot, spare hull, coin greed), elite kills drop relics that permanently change the run (a second projectile, double coin value, a revive, piercing shots, a slow field), and kills and pickups feed a combo meter that multiplies your score up to ×8 — until you take a hit and it resets. High scores are kept per mode, with a top-5 table on the game-over screen.

**Screenshots:** `screenshots/` holds four staged frames from real play — title, mid-action survival, the first boss at half health, and game over — each one produced by playing the actual game rules forward from a seeded world (see `game/src/shots.js`).
