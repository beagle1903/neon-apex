# Horizon Drift — Neo Metro City & Open World

**[Play Live on GitHub Pages → https://beagle1903.github.io/neon-apex/](https://beagle1903.github.io/neon-apex/)**

An open-world 3D arcade driving and drifting game built with **TypeScript**, **Three.js**, and **Vite**. Cruise through a living Neo Metro metropolis, race the 17-checkpoint City Circuit, boost across the Golden Bay Suspension Bridge at sunset, carve through Alpine mountain roads, and tear across Red-Rock Canyon.

## Screenshots

|                       Neo Metro Downtown                        |                      Golden Bay Bridge (Sunset)                      |
| :-------------------------------------------------------------: | :------------------------------------------------------------------: |
|  ![Neo Metro Downtown](screenshots/01-neo-metro-downtown.png)   | ![Golden Bay Bridge at Sunset](screenshots/02-golden-bay-bridge.png) |
| _Starting the 17-checkpoint City Circuit in Neo Metro Downtown_ |     _Turbo boosting across Golden Bay Suspension Bridge at dusk_     |

|                    Alpine Peaks Highway                     |                     Red-Rock Canyon                      |
| :---------------------------------------------------------: | :------------------------------------------------------: |
|  ![Alpine Peaks Highway](screenshots/03-alpine-peaks.png)   |  ![Red-Rock Canyon](screenshots/04-red-rock-canyon.png)  |
| _Cruising past mountain lakes and snow-capped Alpine peaks_ | _Off-road high-speed desert run through Red-Rock Canyon_ |

## Features

- **Seamless Open World & 4 Iconic Biomes**: Instant fast-travel between **Neo Metro City** (Downtown, Central Park, Apex Plaza, Harbor Waterfront), **Golden Bay Suspension Bridge**, **Alpine Mountain Highway**, and **Red-Rock Canyon**.
- **City Circuit Racing**: 17-checkpoint city loop with live lap timing, best-lap tracking, boost refills, and scoring.
- **Arcade Drift & Turbo Physics**: Handbrake drifting with tire smoke and skid marks, multi-surface handling (asphalt, bridge deck, grass, sand, rock, water, ramps), stunt air-time scoring, and nitrous turbo boost.
- **Progressive Vehicle Damage & VFX**: Collisions with walls and traffic cause metallic sparks, progressive damage percentage, hood smoke/fire effects, and automatic wreck recovery.
- **Dynamic Day/Night Cycle**: Cycle time-of-day presets on the fly with smooth sky transitions, headlights, city window lights, and twilight stars.
- **Living Ambient World**: AI city traffic with bump physics, walking pedestrians, sky drones/blimps/birds, sailboats, and drifting clouds.
- **Procedural Web Audio Engine**: Synthesized engine RPM tone, drift tire screech, turbo boost audio, landing thuds, and crash SFX—no external audio files required.
- **Full Telemetry HUD & GPS Radar**: Live speedometer, gear indicator, RPM/boost/damage gauges, zone banner, collapsible controls guide, and real-time GPS minimap with traffic & checkpoint markers.
- **Customization & Cameras**: Switch car paint liveries (`V`) and cycle chase camera modes (`C`) anytime.

## Controls

| Key                               | Action                                     |
| :-------------------------------- | :----------------------------------------- |
| `W` `A` `S` `D` / `↑` `↓` `←` `→` | Drive & Steer                              |
| `Space`                           | Handbrake Drift                            |
| `Shift`                           | Turbo Boost                                |
| `1` / `2` / `3` / `4`             | Fast-Travel: City / Bridge / Alps / Canyon |
| `C`                               | Cycle Camera Mode                          |
| `V`                               | Change Car Paint                           |
| `T`                               | Cycle Time of Day                          |
| `G`                               | Cycle Weather                              |
| `J`                               | Missions & Deliveries Menu                 |
| `X`                               | Cancel / Retry Active Mission              |
| `P`                               | Toggle Police Chases                       |
| `R`                               | Reset to Road & Repair                     |
| `M`                               | Mute / Unmute Audio                        |
| `H`                               | Toggle Controls Panel                      |
| `Esc` / `O`                       | Pause & Settings                           |

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v18+ recommended)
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
| `npm run test:e2e`     | Run Playwright headless WebGL smoke tests against `vite preview`  |

## Project Structure

```text
src/
├── audio/      # Procedural Web Audio engine & SFX synthesizer
├── camera/     # Multi-mode chase camera controller
├── engine/     # Keyboard input manager & fixed/delta game loop
├── game/       # Core DrivingGame coordinator & race logic
├── ui/         # Telemetry HUD & canvas GPS radar minimap
├── vehicle/    # Arcade car physics, procedural 3D car mesh & textures
├── vfx/        # Particle effects (smoke, sparks, turbo, water, skid marks)
└── world/      # Chunked terrain, city layout, landmarks, sky, traffic & pedestrians
```

## Tech Stack

- **TypeScript**
- **Three.js**
- **Vite**
