# Horizon Drift — Neo Metro City & Open World

**[Play Live on GitHub Pages → https://beagle1903.github.io/neon-apex/](https://beagle1903.github.io/neon-apex/)**

An open-world 3D arcade driving and drifting game built with **TypeScript**, **Three.js**, and **Vite**. Swap between four distinct vehicles on the fly, race the 17-checkpoint Neo Metro City Circuit, haul fragile cargo across cross-biome delivery missions, outrun 5-star police interceptors through dynamic storms and global snowfall, and tear across Golden Bay Bridge, Alpine Mountain Highway, and Red-Rock Canyon.

## Screenshots

|                           Neo Metro Downtown (Apex GT3)                            |                  Golden Bay Bridge at Sunset (Curved SUV)                  |
| :--------------------------------------------------------------------------------: | :------------------------------------------------------------------------: |
|            ![Neo Metro Downtown](screenshots/01-neo-metro-downtown.png)            |    ![Golden Bay Bridge at Sunset](screenshots/02-golden-bay-bridge.png)    |
| _Starting the 17-checkpoint City Circuit in Neo Metro with updated HUD & controls_ | _Cruising Golden Bay Suspension Bridge at golden sunset in the Curved SUV_ |

|                 Alpine Peaks in Snow (Heavy Truck)                  |                            Red-Rock Canyon (Metro Bus)                            |
| :-----------------------------------------------------------------: | :-------------------------------------------------------------------------------: |
|      ![Alpine Peaks in Snow](screenshots/03-alpine-peaks.png)       |              ![Red-Rock Canyon](screenshots/04-red-rock-canyon.png)               |
| _Global snowfall across Alpine Mountain Highway in the Heavy Truck_ | _Carving the desert canyon highway in the Metro Bus past a Smash Bonus billboard_ |

|                         Fragile Cargo Delivery Mission                         |                           Police Chase & Night Storm                           |
| :----------------------------------------------------------------------------: | :----------------------------------------------------------------------------: |
| ![Fragile Cargo Delivery Mission](screenshots/05-fragile-delivery-mission.png) |      ![Police Chase & Night Storm](screenshots/06-police-chase-storm.png)      |
|  _Harbor Glassware Rush with Cargo Integrity meter, 3D chevrons & GPS route_   | _Active Police Pursuit in a nighttime storm with Heat stars & GPS escape ring_ |

## Features

- **Seamless Open World & 4 Iconic Biomes**: Instant fast-travel (`1`–`4`) between **Neo Metro City** (Downtown, Central Park, Apex Plaza, Harbor Waterfront), **Golden Bay Suspension Bridge**, **Alpine Mountain Highway**, and **Red-Rock Canyon**.
- **Switchable Player Vehicles (Garage)**: Swap anytime with `B` or via the Pause & Settings Garage (`Esc` / `O`) between **Apex GT3**, **Curved SUV**, **Heavy Truck**, and **Metro Bus**—each featuring custom procedural 3D geometry, tailored handling & suspension physics, multi-circle collision profiles, camera framing, and scaled VFX.
- **Dynamic Weather System**: Cycle through **Clear**, **Fog**, **Rain**, **Storm** (with lightning flashes and distant thunder), and global **Snow** (`G`), dynamically adjusting road grip, wetness/snow accumulation, wet tire spray & snow roosters, overcast lighting, and automatic headlights.
- **Missions & Fragile Cargo Deliveries**: Take on **6 cross-biome point-to-point challenges** via the Missions menu (`J`) or glowing world start pads, including **Fragile Cargo** deliveries (`Harbor Glassware Rush`, `Apex Fragile Courier`) with a live **Cargo Integrity** meter, **Bronze / Silver / Gold** medals, 3D road navigation chevrons, street-grid-aware GPS routing, persistent best records, and quick cancel/retry (`X`).
- **Toggleable Police Chase & Heat System**: Escalate from **1 to 5 stars** by running red lights, crashing into traffic, smashing city props, or destroying billboards. Evade pursuing interceptors equipped with flashing lightbars and wail/yelp sirens using the GPS escape ring and cooldown timer, or toggle police chases On/Off anytime (`P` or Settings menu).
- **City Circuit Racing**: 17-checkpoint Neo Metro city loop with live lap timing, best-lap tracking, boost refills, and scoring (automatically paused during active missions).
- **Arcade Drift, Turbo & Progressive Damage**: Handbrake drifting with tire smoke and skid marks, multi-surface physics (asphalt, bridge deck, grass, sand, rock, water, ramps), stunt air-time scoring, nitrous turbo boost, and progressive collision damage with metallic sparks, hood smoke/fire, and automatic wreck & water-submersion recovery.
- **Living City, Destructibles & Collectibles**: Synchronized traffic lights obeyed by AI city traffic, highway traffic, reactive horns & **Near Miss** score/boost bonuses, smashable street props (traffic cones, benches, bollards, and geyser-spraying fire hydrants), **18 persistent collectible Bonus Billboards**, walking pedestrians, sky drones/blimps/birds, sailboats, and drifting clouds.
- **Dynamic Day/Night Cycle**: Cycle **Morning**, **High Noon**, **Golden Sunset**, and **Moonlit Night** (`T`) with smooth atmospheric sky transitions, headlights, illuminated skyscrapers, and twilight stars.
- **Procedural Web Audio Engine**: Zero-asset Web Audio synthesizer covering engine RPM tone, gear shifts, turbo boost engagement, drift tire screech, wind rush, rain/storm/thunder ambience, police dispatch & wail/yelp sirens, car horns, near-miss whooshes, prop/hydrant/billboard smashes, landing/crash/wreck/water-splash SFX, and mission countdown/medal cues.
- **Full Telemetry HUD & GPS Radar**: Live speedometer, gear indicator, RPM/boost/damage gauges, status badges (surface, time, weather, billboards, missions, police, vehicle, camera, audio, FPS), dedicated Mission & Police Heat panels, collapsible controls guide (`H`), and real-time GPS minimap with traffic, checkpoints, mission routes, and police search zones.
- **Pause & Settings Menu**: Open with `Esc` or `O` to pause and tune **Low / Medium / High** graphics presets, **Shadow Quality** (`Off` / `1024` / `2048`), **Draw Distance**, **Resolution Scale** (`1.0×` / `1.5×` / `2.0×`), **Traffic**, **Pedestrian**, and **Weather & Particles** densities, **Garage** vehicle selection, **Police Chases** toggle, and progress resets for Bonus Billboards and Mission Medals (persisted in `localStorage`).
- **Customization & Cameras**: Switch vehicle paint liveries (`V`) and cycle 4 camera modes—**Chase**, **Far**, **Hood**, and **Showcase** (`C`).

## Controls

| Key                               | Action                                                           |
| :-------------------------------- | :--------------------------------------------------------------- |
| `W` `A` `S` `D` / `↑` `↓` `←` `→` | Drive & Steer                                                    |
| `Space`                           | Handbrake Drift                                                  |
| `Shift`                           | Turbo Boost                                                      |
| `1` / `2` / `3` / `4`             | Fast-Travel: City / Bridge / Alps / Canyon                       |
| `C`                               | Cycle Camera Mode (Chase / Far / Hood / Showcase)                |
| `B`                               | Switch Vehicle (Apex GT3 / Curved SUV / Heavy Truck / Metro Bus) |
| `V`                               | Change Car Paint                                                 |
| `T`                               | Cycle Time of Day (Morning / Noon / Sunset / Night)              |
| `G`                               | Cycle Weather (Clear / Fog / Rain / Storm / Snow)                |
| `J`                               | Missions & Deliveries Menu                                       |
| `X`                               | Cancel / Retry Active Mission                                    |
| `P`                               | Toggle Police Chases (On / Off)                                  |
| `R`                               | Reset to Road & Repair                                           |
| `M`                               | Mute / Unmute Audio                                              |
| `H`                               | Toggle Controls Panel                                            |
| `Esc` / `O`                       | Pause & Settings                                                 |

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v20.19+ or v22+ recommended to match Vite 8 & CI)
- npm

### Installation & Development

```bash
# Install dependencies
npm install

# Start the development server
npm run dev
```

Open the local URL printed by Vite (default: `http://localhost:5173`) in your browser.

### Scripts

| Command                | Description                                                       |
| :--------------------- | :---------------------------------------------------------------- |
| `npm run dev`          | Start Vite development server with HMR                            |
| `npm run build`        | Type-check with TypeScript and build production bundle to `dist/` |
| `npm run preview`      | Preview the production build locally                              |
| `npm run typecheck`    | Run `tsc --noEmit` without emitting files                         |
| `npm run lint`         | Run Biome linter (fails on warnings/errors)                       |
| `npm run format`       | Format TypeScript, CSS, and JSON files with Biome                 |
| `npm run format:check` | Verify formatting with Biome without modifying files              |
| `npm test`             | Run Vitest unit tests                                             |
| `npm run test:watch`   | Run Vitest in interactive watch mode                              |
| `npm run test:e2e`     | Run Playwright headless WebGL smoke tests against `vite preview`  |

## Project Structure

```text
e2e/
└── smoke.spec.ts   # Playwright headless WebGL boot, settings & fast-travel tests
src/
├── audio/          # Procedural Web Audio synth (engine, shifts, weather, sirens, SFX)
├── camera/         # Multi-mode chase camera with occlusion & per-vehicle framing
├── engine/         # Keyboard input manager & game loop
├── game/           # DrivingGame coordinator, City Circuit, Missions & Settings store
├── ui/             # Telemetry HUD, GPS radar minimap, Settings & Mission dialogs
├── vehicle/        # Multi-vehicle specs & procedural 3D builders, physics & liveries
├── vfx/            # Pooled particles (smoke, sparks, spray, snow, shatter) & VFX
└── world/          # Chunked biomes, city grid, sky, weather/snow, traffic lights,
                    # AI traffic, police pursuit, destructibles/billboards & ambience
```

## Tech Stack

- **TypeScript** — Strict type-safe game & simulation code
- **Three.js** — Real-time 3D WebGL rendering & procedural PBR meshes
- **Vite** — Development server with HMR & production bundling
- **Vitest** — Unit test suite across physics, world, weather, police, missions & settings
- **Playwright** — Headless Chromium WebGL end-to-end smoke testing
- **Biome** — Fast linting and code formatting
- **GitHub Actions & GitHub Pages** — Automated CI checks and live web deployment
