import * as THREE from 'three';
import { Input } from '../engine/input';
import { ChunkManager } from '../world/chunkManager';
import { SkySystem } from '../world/sky';
import { WeatherAtmosphere, WeatherSystem } from '../world/weather';
import { LandmarksSystem } from '../world/landmarks';
import { AmbientLifeSystem } from '../world/ambientLife';
import { DestructibleSystem } from '../world/destructibles';
import { PoliceSystem } from '../world/policeSystem';
import { PedestrianSystem } from '../world/pedestrians';
import { SkyLifeSystem } from '../world/skyDrones';
import { CITY_CIRCUIT_CHECKPOINTS, CITY_CONFIG, isInCityBounds } from '../world/cityData';
import { CarPhysics } from '../vehicle/carPhysics';
import { CarMesh } from '../vehicle/carMesh';
import { ParticleSystem } from '../vfx/particles';
import { EngineAudio } from '../audio/engineAudio';
import { ChaseCamera } from '../camera/chaseCamera';
import { Hud } from '../ui/hud';
import { Minimap } from '../ui/minimap';
import { SettingsMenu } from '../ui/settingsMenu';
import { MissionMenu } from '../ui/missionMenu';
import {
  CargoImpactSource,
  MissionDefinition,
  MissionOutcome,
  MissionSystem,
} from './missions';
import { DENSITY_MULTIPLIERS, GameSettings, SettingsStore } from './settings';

export class DrivingGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly sky: SkySystem;
  private readonly weather: WeatherSystem;
  private readonly chunks: ChunkManager;
  private readonly landmarks: LandmarksSystem;
  private readonly ambientLife: AmbientLifeSystem;
  private readonly destructibles: DestructibleSystem;
  private readonly police: PoliceSystem;
  private readonly missions: MissionSystem;
  private readonly pedestrians: PedestrianSystem;
  private readonly skyLife: SkyLifeSystem;
  private readonly carPhysics: CarPhysics;
  private readonly carMesh: CarMesh;
  private readonly particles: ParticleSystem;
  private readonly audio: EngineAudio;
  private readonly chaseCam: ChaseCamera;
  private readonly hud: Hud;
  private readonly minimap: Minimap;
  private readonly settingsStore: SettingsStore;
  private readonly settingsMenu: SettingsMenu;
  private readonly missionMenu: MissionMenu;

  private viewportWidth = window.innerWidth;
  private viewportHeight = window.innerHeight;
  private isPaused = false;
  private skipMenuOpenFrames = 0;

  private elapsed = 0;
  private particleTimer = 0;
  private sprayTimer = 0;
  private skidTimer = 0;
  private smokeTimer = 0;
  private bubbleTimer = 0;
  private wreckResetTimer = 0;
  private submergedResetTimer = 0;

  // City Circuit racing state
  private nextCheckpointIdx = 0;
  private lapNumber = 1;
  private lapRunning = false;
  private lapTimeSec = 0;
  private bestLapSec: number | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly input: Input
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1900);

    this.sky = new SkySystem(this.scene, this.renderer);
    this.weather = new WeatherSystem();
    this.scene.add(this.weather.group);
    this.chunks = new ChunkManager();
    this.scene.add(this.chunks.group);

    this.landmarks = new LandmarksSystem();
    this.scene.add(this.landmarks.group);

    this.ambientLife = new AmbientLifeSystem();
    this.scene.add(this.ambientLife.group);

    this.destructibles = new DestructibleSystem();
    this.scene.add(this.destructibles.group);

    this.police = new PoliceSystem();
    this.scene.add(this.police.group);

    this.missions = new MissionSystem();
    this.scene.add(this.missions.group);

    this.pedestrians = new PedestrianSystem();
    this.scene.add(this.pedestrians.group);

    this.skyLife = new SkyLifeSystem();
    this.scene.add(this.skyLife.group);

    this.carPhysics = new CarPhysics();
    this.carMesh = new CarMesh();
    this.scene.add(this.carMesh.group);

    this.particles = new ParticleSystem();
    this.scene.add(this.particles.group);

    this.audio = new EngineAudio();
    this.chaseCam = new ChaseCamera();
    this.hud = new Hud();
    this.minimap = new Minimap();
    this.settingsStore = new SettingsStore();
    const handleDialogOpenChange = (open: boolean) => {
      this.isPaused = this.settingsMenu.isOpen || this.missionMenu.isOpen || open;
      this.audio.setPaused(this.isPaused);
      this.input.clear();
      if (!this.isPaused) {
        // Prevent the Escape key that closed the dialog from re-opening it on the same tick
        this.skipMenuOpenFrames = 2;
      }
    };
    this.settingsMenu = new SettingsMenu(
      this.settingsStore,
      handleDialogOpenChange,
      () => {
        const progress = this.destructibles.resetBillboards();
        this.settingsMenu.updateBillboardProgress(progress.smashed, progress.total);
        this.hud.showToast(`BILLBOARD PROGRESS RESET (0/${progress.total})`);
      },
      () => {
        const progress = this.missions.resetRecords();
        this.settingsMenu.updateMissionProgress(progress.completed, progress.total);
        this.hud.showToast(`MISSION MEDALS RESET (0/${progress.total})`);
      }
    );
    this.missionMenu = new MissionMenu(
      this.missions,
      handleDialogOpenChange,
      (mission) => this.launchMissionFromMenu(mission),
      () => {
        const cancelled = this.missions.cancelMission();
        if (cancelled) {
          this.hud.showToast(`MISSION CANCELLED: ${cancelled.name.toUpperCase()}`);
        }
      }
    );
    const initialBillboards = this.destructibles.getBillboardProgress();
    this.settingsMenu.updateBillboardProgress(initialBillboards.smashed, initialBillboards.total);
    const initialMissions = this.missions.getProgressSummary();
    this.settingsMenu.updateMissionProgress(initialMissions.completed, initialMissions.total);

    this.applySettings(this.settingsStore.get(), true);
    this.settingsStore.subscribe((next) => this.applySettings(next, false));

    this.chunks.initAround(this.carPhysics.position.x, this.carPhysics.position.z);
    this.carMesh.sync(this.carPhysics, this.sky.nightFactor, 0);
    this.chaseCam.snap(this.camera, this.carPhysics);

    const unlock = () => this.audio.unlock();
    window.addEventListener('keydown', unlock, { once: true });
    window.addEventListener('pointerdown', unlock, { once: true });
  }

  resize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
    const dpr = Math.min(window.devicePixelRatio || 1, this.settingsStore.get().maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private applySettings(settings: Readonly<GameSettings>, isInit: boolean): void {
    // 1. Resolution scale (maxDpr)
    const dpr = Math.min(window.devicePixelRatio || 1, settings.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);

    // 2. Shadow quality (Off / 1024 / 2048)
    const shadowsEnabled = settings.shadowQuality !== 'off';
    const shadowToggled = this.renderer.shadowMap.enabled !== shadowsEnabled;
    this.renderer.shadowMap.enabled = shadowsEnabled;
    this.sky.setShadowQuality(settings.shadowQuality);
    if (shadowToggled && !isInit) {
      this.renderer.shadowMap.needsUpdate = true;
      const seen = new Set<THREE.Material>();
      this.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat && !seen.has(mat) && 'roughness' in mat) {
              seen.add(mat);
              mat.needsUpdate = true;
            }
          }
        }
      });
    }

    // 3. Chunk draw distance (viewRadius)
    if (isInit) {
      this.chunks.setViewRadius(settings.viewRadius);
    } else {
      this.chunks.setViewRadius(
        settings.viewRadius,
        this.carPhysics.position.x,
        this.carPhysics.position.z
      );
    }

    // 4. Ambient traffic, pedestrian & particle density scaling
    this.ambientLife.setDensity(DENSITY_MULTIPLIERS[settings.trafficDensity]);
    this.pedestrians.setDensity(DENSITY_MULTIPLIERS[settings.pedestrianDensity]);
    const weatherMult = DENSITY_MULTIPLIERS[settings.weatherDensity];
    this.particles.setDensity(weatherMult);
    this.weather.setDensity(weatherMult);

    // 5. Police Chases On/Off toggle
    this.police.setEnabled(settings.policeEnabled);
  }

  update(dt: number): void {
    // Pause, Settings (Esc/O) & Mission Picker (J) dialog toggles
    if (this.isPaused) {
      if (this.settingsMenu.isOpen && this.input.wasPressed('KeyO')) {
        this.settingsMenu.close();
      } else if (this.missionMenu.isOpen && this.input.wasPressed('KeyJ')) {
        this.missionMenu.close();
      }
      this.input.endFrame();
      return;
    }

    if (this.skipMenuOpenFrames > 0) {
      this.skipMenuOpenFrames--;
    } else if (this.input.wasPressed('Escape') || this.input.wasPressed('KeyO')) {
      this.settingsMenu.open();
      this.input.endFrame();
      return;
    } else if (this.input.wasPressed('KeyJ')) {
      this.missionMenu.open();
      this.input.endFrame();
      return;
    }

    this.elapsed += dt;
    if (this.lapRunning) {
      this.lapTimeSec += dt;
    }

    // Fast-travel to iconic locations (1-4)
    let teleportedThisFrame = false;
    if (this.input.wasPressed('Digit1')) {
      this.missions.cancelMission();
      this.teleportAndLoad(0, 18, 0, 'NEO METRO CITY CIRCUIT');
      this.nextCheckpointIdx = 0;
      this.lapRunning = false;
      this.lapTimeSec = 0;
      teleportedThisFrame = true;
    } else if (this.input.wasPressed('Digit2')) {
      this.missions.cancelMission();
      this.teleportAndLoad(0, -492, 0, 'GOLDEN BAY SUSPENSION BRIDGE');
      teleportedThisFrame = true;
    } else if (this.input.wasPressed('Digit3')) {
      this.missions.cancelMission();
      this.teleportAndLoad(0, -965, 0, 'ALPINE MOUNTAIN HIGHWAY');
      teleportedThisFrame = true;
    } else if (this.input.wasPressed('Digit4')) {
      this.missions.cancelMission();
      this.teleportAndLoad(-560, -160, Math.PI / 2, 'RED-ROCK CANYON');
      teleportedThisFrame = true;
    }

    // Handle automatic reset countdown after hitting 100% damage
    if (this.wreckResetTimer > 0) {
      this.wreckResetTimer -= dt;
      if (this.wreckResetTimer <= 0) {
        this.carPhysics.resetToRoad();
        this.chaseCam.snap(this.camera, this.carPhysics);
        this.hud.showToast('CAR REPAIRED — 0% DAMAGE');
      }
    }

    // Handle automatic roadside recovery after sinking in water
    if (this.submergedResetTimer > 0) {
      this.submergedResetTimer -= dt;
      if (this.submergedResetTimer <= 0) {
        this.carPhysics.resetToRoad();
        this.chaseCam.snap(this.camera, this.carPhysics);
        this.hud.showToast('RECOVERED TO ROADSIDE');
      }
    }

    // Action keys
    if (this.input.wasPressed('KeyR')) {
      this.wreckResetTimer = 0;
      this.submergedResetTimer = 0;
      this.carPhysics.resetToRoad();
      this.chaseCam.snap(this.camera, this.carPhysics);
      this.hud.showToast('RESET & REPAIRED');
    }
    if (this.input.wasPressed('KeyC')) {
      const mode = this.chaseCam.cycleMode();
      this.hud.showToast(`CAMERA: ${mode.toUpperCase()}`);
    }
    if (this.input.wasPressed('KeyT')) {
      this.sky.cyclePreset();
      this.hud.showToast(`TIME: ${this.sky.getTimeLabel()}`);
    }
    let weatherCycledThisFrame = false;
    if (this.input.wasPressed('KeyG')) {
      this.weather.cycleWeather();
      this.hud.showToast(`WEATHER: ${this.weather.getToastLabel()}`);
      weatherCycledThisFrame = true;
    }
    if (this.input.wasPressed('KeyV')) {
      const paintName = this.carMesh.cyclePaint();
      this.hud.showToast(`PAINT: ${paintName}`);
    }
    if (this.input.wasPressed('KeyM')) {
      const muted = this.audio.toggleMute();
      this.hud.showToast(muted ? 'AUDIO MUTED' : 'AUDIO ON');
    }
    if (this.input.wasPressed('KeyP')) {
      const nextEnabled = !this.settingsStore.get().policeEnabled;
      this.settingsStore.update({ policeEnabled: nextEnabled });
      this.hud.showToast(
        nextEnabled ? 'POLICE CHASES: ON' : 'POLICE CHASES: OFF — HEAT CLEARED'
      );
    }
    if (this.input.wasPressed('KeyX')) {
      const cancelled = this.missions.cancelMission();
      if (cancelled) {
        this.hud.showToast(`MISSION CANCELLED — PRESS X TO RETRY OR J FOR MISSIONS`);
      } else {
        const lastId = this.missions.getLastMissionId();
        const lastMission = lastId
          ? this.missions.getCatalog().find((m) => m.id === lastId)
          : null;
        if (lastMission) {
          this.launchMissionFromMenu(lastMission);
        } else {
          this.hud.showToast('PRESS J TO PICK A MISSION');
        }
      }
    }
    if (this.input.wasPressed('KeyH')) {
      this.hud.toggleControls();
    }

    // Driving inputs
    let throttle = 0;
    if (this.input.isDown('KeyW') || this.input.isDown('ArrowUp')) throttle += 1;
    if (this.input.isDown('KeyS') || this.input.isDown('ArrowDown')) throttle -= 1;

    let steer = 0;
    if (this.input.isDown('KeyA') || this.input.isDown('ArrowLeft')) steer += 1;
    if (this.input.isDown('KeyD') || this.input.isDown('ArrowRight')) steer -= 1;

    const handbrake = this.input.isDown('Space');
    const boost = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');

    const nearbyProps = this.chunks.getNearbyPropColliders(
      this.carPhysics.position.x,
      this.carPhysics.position.z
    );
    const currentWeather = this.weather.getAtmosphere();
    const events = this.carPhysics.update(
      dt,
      { throttle, steer, handbrake, boost },
      nearbyProps,
      {
        wetness: currentWeather.wetness,
        snowFactor: currentWeather.snowFactor,
      }
    );

    // Water submersion splash, audio & roadside recovery countdown
    if (events.submergedTriggered) {
      this.wreckResetTimer = 0;
      this.submergedResetTimer = 2.2;
      const entryIntensity = Math.min(1, Math.max(0.45, this.carPhysics.speedKmh / 90));
      this.particles.spawnWaterSplash(
        this.carPhysics.position.x,
        this.carPhysics.submergedWaterY,
        this.carPhysics.position.z,
        entryIntensity
      );
      this.audio.playWaterSplash(entryIntensity);
      const submergedFail = this.missions.failActiveMission('submerged');
      if (submergedFail) {
        this.audio.playMissionFail();
        this.hud.showToast('SUBMERGED — MISSION FAILED', true);
      } else {
        this.hud.showToast('SUBMERGED — RECOVERING TO ROADSIDE...', true);
      }
    }

    // Impact & stunt feedback
    if (events.landedImpact > 0.12) {
      this.particles.spawnLandingBurst(
        this.carPhysics.position.x,
        this.carPhysics.position.y - 0.55,
        this.carPhysics.position.z,
        events.landedImpact
      );
      this.audio.playLandingThud(events.landedImpact);

      // Extreme hard jump landing causes light chassis damage
      if (events.landedImpact > 0.72) {
        this.handleDamageImpact(events.landedImpact * 0.55, 0.7);
      }
      if (events.landedImpact > 0.45) {
        this.handleFragileCargoImpact(events.landedImpact, 'landing');
      }
    }

    // Update ambient traffic (signals, horns, city + highway bump collisions), destructibles, pedestrians & sky life
    const trafficResult = this.ambientLife.update(
      dt,
      this.elapsed,
      this.carPhysics.position,
      this.carPhysics.velocity
    );
    const trafficImpact = trafficResult.bumpImpact;
    if (trafficResult.hornTriggered) {
      this.audio.playCarHorn(trafficResult.hornIsHeavy, trafficResult.hornIntensity);
    }
    if (trafficImpact > 0.14) {
      const heatUp = this.police.reportTrafficCrash(
        trafficImpact,
        this.carPhysics.speedKmh,
        this.carPhysics.position.x,
        this.carPhysics.position.z,
        this.carPhysics.yaw
      );
      if (heatUp !== null) {
        this.onPoliceHeatEscalated(heatUp);
      }
    }

    const destructResult = this.destructibles.update(
      dt,
      this.elapsed,
      this.carPhysics.position,
      this.carPhysics.velocity,
      this.sky.nightFactor
    );
    for (const hit of destructResult.propHits) {
      this.audio.playPropSmash(hit.kind, hit.impactSpeed);
      if (hit.kind === 'hydrant') {
        this.audio.playHydrantGeyser();
      }
      if (hit.kind !== 'cone') {
        this.handleFragileCargoImpact(Math.min(1, hit.impactSpeed / 30), 'prop');
      }
      const propHeatUp = this.police.reportPropSmash(
        hit.kind,
        hit.impactSpeed,
        this.carPhysics.speedKmh,
        this.carPhysics.position.x,
        this.carPhysics.position.z,
        this.carPhysics.yaw
      );
      if (propHeatUp !== null) {
        this.onPoliceHeatEscalated(propHeatUp);
      }
      const puffColor =
        hit.kind === 'cone'
          ? 0xf97316
          : hit.kind === 'bench'
            ? 0x9a5b32
            : hit.kind === 'hydrant'
              ? 0xdc2626
              : 0x94a3b8;
      this.particles.spawnPuff(
        hit.x,
        hit.y,
        hit.z,
        (Math.random() - 0.5) * 4,
        2.2 + Math.random() * 2,
        (Math.random() - 0.5) * 4,
        puffColor,
        0.24,
        0.7,
        0.42
      );
    }
    for (const pulse of destructResult.geyserPulses) {
      this.particles.spawnHydrantGeyser(pulse.x, pulse.y, pulse.z, pulse.strength);
    }
    for (const bb of destructResult.billboardSmashes) {
      this.particles.spawnBillboardShatter(
        bb.x,
        bb.y,
        bb.z,
        bb.colorHex,
        this.carPhysics.velocity.x,
        this.carPhysics.velocity.z
      );
      this.audio.playBillboardSmash();
      this.carPhysics.boost = Math.min(100, this.carPhysics.boost + 50);
      this.carPhysics.totalScore += bb.allCompleted ? 2500 : 500;
      this.settingsMenu.updateBillboardProgress(bb.smashedCount, bb.totalCount);
      this.hud.showToast(
        bb.allCompleted
          ? `ALL ${bb.totalCount}/${bb.totalCount} BILLBOARDS SMASHED! +2500`
          : `BILLBOARD ${bb.smashedCount}/${bb.totalCount}  +500`
      );
      const bbHeatUp = this.police.reportBillboardSmash(
        this.carPhysics.speedKmh,
        this.carPhysics.position.x,
        this.carPhysics.position.z,
        this.carPhysics.yaw
      );
      if (bbHeatUp !== null) {
        this.onPoliceHeatEscalated(bbHeatUp);
      }
    }

    this.pedestrians.update(dt, this.elapsed, this.carPhysics.position);
    this.skyLife.update(dt, this.elapsed, this.sky.nightFactor);

    // Update Police Heat & Interceptor Pursuit AI
    const policeResult = this.police.update(
      dt,
      this.elapsed,
      this.carPhysics.position,
      this.carPhysics.velocity,
      this.carPhysics.yaw,
      this.carPhysics.speedKmh,
      this.sky.nightFactor,
      !this.carPhysics.isWrecked && !this.carPhysics.isSubmerged
    );
    if (policeResult.heatEscalatedTo !== null) {
      this.onPoliceHeatEscalated(
        policeResult.heatEscalatedTo,
        policeResult.redLightViolation ? 'RED LIGHT RUN!' : undefined
      );
    } else if (policeResult.redLightViolation) {
      this.audio.playPoliceDispatch(this.police.getHeatLevel());
      this.hud.showToast('RED LIGHT VIOLATION! POLICE ALERTED', true);
    }
    if (policeResult.stateChangedTo === 'cooldown') {
      this.hud.showToast('ESCAPING SEARCH ZONE — HOLD OUT FOR COOLDOWN');
    }
    if (policeResult.bustedEvent) {
      const penalty = Math.min(this.carPhysics.totalScore, policeResult.bustedEvent.scorePenalty);
      this.carPhysics.totalScore -= penalty;
      this.police.setLastOutcomePenalty(penalty);
      this.audio.playPoliceBusted();
      this.hud.flashDamage(0.9);
      this.wreckResetTimer = 0;
      this.submergedResetTimer = 0;
      this.carPhysics.resetToRoad();
      this.chaseCam.snap(this.camera, this.carPhysics);
      this.hud.showToast(
        penalty > 0 ? `BUSTED! -${penalty} PTS — HEAT CLEARED` : 'BUSTED! HEAT CLEARED',
        true
      );
    } else if (policeResult.escapedEvent) {
      this.carPhysics.totalScore += policeResult.escapedEvent.scoreBonus;
      this.carPhysics.boost = Math.min(100, this.carPhysics.boost + 40);
      this.audio.playPoliceEscaped();
      this.hud.showToast(
        `ESCAPED HEAT ${policeResult.escapedEvent.heatLevel}!  +${policeResult.escapedEvent.scoreBonus}`
      );
    }

    // Pick strongest collision source (building wall, ambient traffic, police cruiser, or solid rural/park prop)
    let bestImpact = events.wallImpact;
    let bestMult = 1.0;
    let bestSource: CargoImpactSource = 'wall';
    if (trafficImpact > bestImpact) {
      bestImpact = trafficImpact;
      bestMult = 1.15;
      bestSource = 'traffic';
    }
    if (policeResult.policeImpact > bestImpact) {
      bestImpact = policeResult.policeImpact;
      bestMult = 1.2;
      bestSource = 'traffic';
    }
    if (events.propImpact > bestImpact) {
      bestImpact = events.propImpact;
      bestMult = events.propDamageMultiplier;
      bestSource = 'prop';
    }

    if (events.propImpact > 0.1 && events.propKind) {
      this.particles.spawnPropDebris(
        this.carPhysics.position.x,
        this.carPhysics.position.y + 0.1,
        this.carPhysics.position.z,
        events.propKind,
        events.propImpact
      );
    }

    if (bestImpact > 0.1) {
      this.handleDamageImpact(bestImpact, bestMult);
      this.handleFragileCargoImpact(bestImpact, bestSource);
    }

    // Update Point-to-Point Missions & Delivery Beacons
    const missionEvents = this.missions.update(dt, this.elapsed, this.carPhysics.position);
    if (missionEvents.started) {
      this.audio.playMissionStart();
      this.hud.showToast(
        missionEvents.started.fragile
          ? `FRAGILE MISSION: ${missionEvents.started.name.toUpperCase()} — DRIVE CLEAN!`
          : `MISSION STARTED: ${missionEvents.started.name.toUpperCase()}`
      );
    } else if (missionEvents.completed) {
      this.handleMissionCompleted(missionEvents.completed);
    } else if (missionEvents.failed) {
      this.handleMissionFailed(missionEvents.failed);
    }

    if (events.airTimeScored > 0) {
      const pts = Math.round(events.airTimeScored * 150);
      this.hud.showToast(`BIG AIR ${events.airTimeScored.toFixed(1)}s  +${pts}`);
    } else if (events.driftScoreBanked > 0) {
      this.hud.showToast(`DRIFT BANKED  +${events.driftScoreBanked}`);
    }

    // Check City Circuit Checkpoint progression
    this.checkCircuitCheckpoint();

    // Check wilderness highway boost gate
    const gate = this.chunks.checkGatePickup(
      this.carPhysics.position.x,
      this.carPhysics.position.y,
      this.carPhysics.position.z
    );
    if (gate) {
      this.carPhysics.totalScore += 250;
      this.carPhysics.boost = Math.min(100, this.carPhysics.boost + 45);
      this.audio.playGateChime();
      this.hud.showToast('BOOST GATE  +250');
    }

    const weatherEvents = this.weather.update(
      dt,
      this.carPhysics.position,
      this.carPhysics.velocity,
      this.sky.nightFactor
    );
    if (weatherEvents.thunderIntensity > 0) {
      this.audio.playThunder(weatherEvents.thunderIntensity);
    }
    if (
      weatherEvents.effectiveStateChanged &&
      !teleportedThisFrame &&
      !weatherCycledThisFrame
    ) {
      this.hud.showToast(`WEATHER: ${this.weather.getToastLabel()}`);
    }
    const activeWeather = this.weather.getAtmosphere();

    this.emitVehicleVfx(dt, activeWeather);

    // Update world, landmarks, sky, car mesh, particles, audio, and camera
    this.chunks.update(
      this.carPhysics.position.x,
      this.carPhysics.position.z,
      this.elapsed,
      this.sky.nightFactor
    );
    this.landmarks.update(dt, this.elapsed, this.nextCheckpointIdx, this.sky.nightFactor);
    this.sky.update(dt, this.carPhysics.position, activeWeather);
    const carHeadlightFactor = Math.min(
      1,
      Math.max(
        this.sky.nightFactor,
        activeWeather.overcastFactor * 0.55 + activeWeather.fogFactor * 0.25
      )
    );
    const rainLightFactor = Math.max(activeWeather.precipIntensity, activeWeather.fogFactor * 0.6);
    this.carMesh.sync(this.carPhysics, carHeadlightFactor, this.elapsed, rainLightFactor);
    this.particles.update(dt);
    const policeTelemetry = this.police.getTelemetry();
    this.audio.update(
      this.carPhysics.rpm,
      this.carPhysics.speedKmh,
      this.carPhysics.driftIntensity,
      this.carPhysics.isBoosting,
      this.carPhysics.surface === 'road' ||
        this.carPhysics.surface === 'bridge' ||
        this.carPhysics.surface === 'ramp',
      this.carPhysics.isSubmerged,
      activeWeather.precipIntensity * (1 - activeWeather.snowFactor),
      policeTelemetry.sirenIntensity,
      policeTelemetry.sirenUrgency
    );
    this.chaseCam.update(this.camera, this.carPhysics, dt);

    this.input.endFrame();
  }

  render(fps: number): void {
    this.renderer.render(this.scene, this.camera);
    this.settingsMenu.updateFps(fps);
    this.hud.update(
      this.isPaused ? 0 : 1 / Math.max(20, fps),
      this.carPhysics,
      fps,
      this.sky.getTimeLabel(),
      this.weather.getState(),
      this.weather.getBadgeLabel(),
      this.destructibles.getBillboardProgress(),
      this.chaseCam.mode,
      this.audio.muted,
      {
        zoneName: this.getCurrentZoneName(),
        checkpointIndex: this.nextCheckpointIdx,
        totalCheckpoints: CITY_CIRCUIT_CHECKPOINTS.length,
        lapNumber: this.lapNumber,
        lapTimeSec: this.lapTimeSec,
        bestLapSec: this.bestLapSec,
      },
      this.missions.getTelemetry(this.carPhysics.position),
      this.police.getTelemetry()
    );
    this.minimap.render(
      this.carPhysics.position.x,
      this.carPhysics.position.z,
      this.carPhysics.yaw,
      this.nextCheckpointIdx,
      this.ambientLife.getTrafficPoints(),
      this.missions.getMinimapOverlay(),
      this.elapsed,
      this.police.getMinimapOverlay()
    );
  }

  private handleDamageImpact(impact: number, multiplier: number): void {
    const added = this.carPhysics.applyImpactDamage(impact, multiplier);
    if (added <= 0) return;

    this.hud.flashDamage(impact);

    const densityScale = DENSITY_MULTIPLIERS[this.settingsStore.get().weatherDensity];

    // Metallic crash sparks burst
    const sparkCount = Math.max(2, Math.round(Math.min(14, 5 + Math.round(impact * 10)) * densityScale));
    for (let i = 0; i < sparkCount; i++) {
      this.particles.spawnPuff(
        this.carPhysics.position.x,
        this.carPhysics.position.y + 0.15,
        this.carPhysics.position.z,
        (Math.random() - 0.5) * 11,
        2.2 + Math.random() * 4.5,
        (Math.random() - 0.5) * 11,
        i % 2 === 0 ? 0xf59e0b : 0xfef08a,
        0.18,
        0.38,
        0.34
      );
    }

    if (this.carPhysics.isWrecked) {
      this.wreckResetTimer = 1.65;
      this.audio.playWreckBoom();
      this.hud.flashDamage(1);
      const wreckFail = this.missions.failActiveMission('wrecked');
      this.hud.showToast(
        wreckFail ? 'CAR WRECKED — MISSION FAILED' : 'CAR WRECKED (100%) — RESETTING...',
        true
      );

      // Dramatic fireball & heavy dark smoke plume on 100% wreck
      for (let i = 0; i < 18; i++) {
        const isFire = i < 8;
        this.particles.spawnPuff(
          this.carPhysics.position.x + (Math.random() - 0.5) * 1.4,
          this.carPhysics.position.y + 0.35,
          this.carPhysics.position.z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 7,
          2.5 + Math.random() * 5,
          (Math.random() - 0.5) * 7,
          isFire ? 0xf97316 : 0x1f2937,
          isFire ? 0.55 : 0.7,
          isFire ? 1.6 : 2.6,
          isFire ? 0.55 : 1.15
        );
      }
    } else {
      this.audio.playCrashCrunch(impact);
      this.hud.showToast(
        `CRASH +${added}%  (${Math.round(this.carPhysics.damage)}% DMG)`,
        this.carPhysics.damage >= 70
      );
    }
  }

  private launchMissionFromMenu(mission: MissionDefinition): void {
    this.wreckResetTimer = 0;
    this.submergedResetTimer = 0;
    this.police.clearPursuit();
    this.carPhysics.teleportTo(mission.startX, mission.startZ, mission.startYaw);
    this.chunks.initAround(mission.startX, mission.startZ);
    this.chaseCam.snap(this.camera, this.carPhysics);
    const started = this.missions.startMission(mission.id);
    if (started) {
      this.audio.playMissionStart();
      this.hud.showToast(
        started.fragile
          ? `FRAGILE MISSION: ${started.name.toUpperCase()} — DRIVE CLEAN!`
          : `MISSION STARTED: ${started.name.toUpperCase()}`
      );
    }
  }

  private handleFragileCargoImpact(severity: number, source: CargoImpactSource): void {
    const cargoEvent = this.missions.applyCargoImpact(severity, source);
    if (!cargoEvent) return;
    if (cargoEvent.failed) {
      this.handleMissionFailed(cargoEvent.failed);
      return;
    }
    this.audio.playCargoWarning(cargoEvent.remaining);
    this.hud.showToast(
      `CARGO DAMAGED -${cargoEvent.loss}% (${cargoEvent.remaining}% INTEGRITY)`,
      true
    );
  }

  private handleMissionCompleted(outcome: MissionOutcome): void {
    this.carPhysics.totalScore += outcome.scoreAwarded;
    this.carPhysics.boost = Math.min(100, this.carPhysics.boost + 60);
    const progress = this.missions.getProgressSummary();
    this.settingsMenu.updateMissionProgress(progress.completed, progress.total);
    if (outcome.medal !== 'none') {
      this.audio.playMissionComplete(outcome.medal);
    }
    const medalLabel = outcome.medal.toUpperCase();
    const bestSuffix = outcome.isNewBest ? ' ★ NEW BEST' : '';
    const cargoSuffix = outcome.fragile ? ` (${outcome.cargoIntegrity}% CARGO)` : '';
    this.hud.showToast(
      `${medalLabel} MEDAL! +${outcome.scoreAwarded}${cargoSuffix}${bestSuffix}`
    );
  }

  private handleMissionFailed(outcome: MissionOutcome): void {
    this.audio.playMissionFail();
    if (outcome.failReason === 'cargo_destroyed') {
      this.hud.showToast('CARGO DESTROYED — MISSION FAILED', true);
    } else if (outcome.failReason === 'timeout') {
      this.hud.showToast(`TIME EXPIRED — ${outcome.missionName.toUpperCase()} FAILED`, true);
    } else {
      this.hud.showToast(`MISSION FAILED: ${outcome.missionName.toUpperCase()}`, true);
    }
  }

  private onPoliceHeatEscalated(heatLevel: number, prefix?: string): void {
    this.audio.playPoliceDispatch(heatLevel);
    const label = prefix
      ? `${prefix} HEAT LEVEL ${heatLevel}`
      : `POLICE PURSUIT — HEAT LEVEL ${heatLevel}`;
    this.hud.showToast(label, true);
  }

  private teleportAndLoad(x: number, z: number, yaw: number, label: string): void {
    this.wreckResetTimer = 0;
    this.submergedResetTimer = 0;
    this.police.clearPursuit();
    this.carPhysics.teleportTo(x, z, yaw);
    this.chunks.initAround(x, z);
    this.chaseCam.snap(this.camera, this.carPhysics);
    this.hud.showToast(label);
  }

  private checkCircuitCheckpoint(): void {
    const cp = CITY_CIRCUIT_CHECKPOINTS[this.nextCheckpointIdx];
    if (!cp) return;
    const dx = this.carPhysics.position.x - cp.x;
    const dz = this.carPhysics.position.z - cp.z;
    if (dx * dx + dz * dz < 16 * 16) {
      this.audio.playGateChime();
      this.carPhysics.boost = Math.min(100, this.carPhysics.boost + 35);

      if (this.nextCheckpointIdx === 0) {
        if (this.lapRunning && this.lapTimeSec > 8) {
          // Completed a full lap!
          if (this.bestLapSec === null || this.lapTimeSec < this.bestLapSec) {
            this.bestLapSec = this.lapTimeSec;
            this.hud.showToast(`NEW BEST LAP! +1500`);
          } else {
            this.hud.showToast(`LAP ${this.lapNumber} COMPLETE! +1500`);
          }
          this.carPhysics.totalScore += 1500;
          this.lapNumber += 1;
          this.lapTimeSec = 0;
        } else {
          this.lapRunning = true;
          this.lapTimeSec = 0;
          this.hud.showToast('CITY CIRCUIT STARTED!');
        }
      } else {
        this.carPhysics.totalScore += 200;
        const label = cp.label
          ? `${cp.label} (${this.nextCheckpointIdx}/${CITY_CIRCUIT_CHECKPOINTS.length})`
          : `CHECKPOINT ${this.nextCheckpointIdx}/${CITY_CIRCUIT_CHECKPOINTS.length}`;
        this.hud.showToast(label);
      }

      this.nextCheckpointIdx = (this.nextCheckpointIdx + 1) % CITY_CIRCUIT_CHECKPOINTS.length;
    }
  }

  private getCurrentZoneName(): string {
    const x = this.carPhysics.position.x;
    const z = this.carPhysics.position.z;

    if (z <= CITY_CONFIG.BRIDGE_START_Z && z >= CITY_CONFIG.BRIDGE_END_Z && Math.abs(x) < 28) {
      return 'GOLDEN BAY BRIDGE';
    }
    if (z < CITY_CONFIG.BRIDGE_END_Z) {
      return 'ALPINE PEAKS';
    }
    if (isInCityBounds(x, z)) {
      if (x > -72 && x < 72 && z > 88 && z < 232) return 'CENTRAL PARK';
      if (z < -360) return 'HARBOR WATERFRONT';
      if (Math.hypot(x - 40, z + 200) < 120) return 'APEX PLAZA';
      return 'NEO METRO DOWNTOWN';
    }
    if (x < -480) return 'RED-ROCK CANYON';
    return 'COASTAL HIGHLANDS';
  }

  private emitVehicleVfx(dt: number, weather: WeatherAtmosphere): void {
    this.particleTimer += dt;
    this.sprayTimer += dt;
    this.skidTimer += dt;
    this.smokeTimer += dt;
    this.bubbleTimer += dt;

    const vfxScale = DENSITY_MULTIPLIERS[this.settingsStore.get().weatherDensity];

    // Rising foam & bubbles while sinking underwater
    if (this.carPhysics.isSubmerged) {
      if (this.bubbleTimer >= 0.085 / vfxScale) {
        this.bubbleTimer = 0;
        this.particles.spawnWaterBubble(
          this.carPhysics.position.x,
          this.carPhysics.submergedWaterY,
          this.carPhysics.position.z
        );
      }
      return;
    }

    // Progressive engine hood smoke & fire sparks based on damage %
    const smokeInterval = (this.carPhysics.isWrecked ? 0.04 : 0.075) / vfxScale;
    if (this.carPhysics.damage >= 35 && this.smokeTimer >= smokeInterval) {
      this.smokeTimer = 0;
      const fwd = this.carPhysics.getForward();
      const hoodX = this.carPhysics.position.x + fwd.x * 1.15;
      const hoodY = this.carPhysics.position.y + 0.72;
      const hoodZ = this.carPhysics.position.z + fwd.z * 1.15;
      const severe = this.carPhysics.damage >= 70;

      this.particles.spawnPuff(
        hoodX + (Math.random() - 0.5) * 0.55,
        hoodY,
        hoodZ + (Math.random() - 0.5) * 0.55,
        (Math.random() - 0.5) * 1.3,
        3.2 + Math.random() * 1.8,
        (Math.random() - 0.5) * 1.3,
        severe ? 0x1e242b : 0xdbe4ee,
        0.45,
        severe ? 2.25 : 1.55,
        severe ? 1.2 : 0.95
      );

      if (severe && Math.random() < (this.carPhysics.isWrecked ? 0.85 : 0.45)) {
        this.particles.spawnPuff(
          hoodX + (Math.random() - 0.5) * 0.4,
          hoodY + 0.1,
          hoodZ + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.5,
          2.6 + Math.random() * 1.6,
          (Math.random() - 0.5) * 1.5,
          Math.random() < 0.5 ? 0xf97316 : 0xfacc15,
          0.3,
          0.9,
          0.45
        );
      }
    }

    const rearL = this.carPhysics.wheels[2];
    const rearR = this.carPhysics.wheels[3];
    const onOffroad =
      this.carPhysics.surface === 'grass' ||
      this.carPhysics.surface === 'sand' ||
      this.carPhysics.surface === 'shoulder';

    // Wet-road water spray / Alpine snow rooster tails behind grounded tires at speed
    const isSnowSpray = weather.snowFactor > 0.35;
    const sprayStrength = isSnowSpray ? weather.snowFactor : weather.wetness;
    const onSpraySurface =
      this.carPhysics.surface === 'road' ||
      this.carPhysics.surface === 'bridge' ||
      this.carPhysics.surface === 'ramp' ||
      this.carPhysics.surface === 'shoulder' ||
      (isSnowSpray && onOffroad);
    if (
      onSpraySurface &&
      sprayStrength > 0.18 &&
      this.carPhysics.speedKmh > 26 &&
      this.sprayTimer >= 0.04 / vfxScale
    ) {
      this.sprayTimer = 0;
      const fwd = this.carPhysics.getForward();
      const speedNorm = Math.min(1, (this.carPhysics.speedKmh - 24) / 140);
      const sprayIntensity = sprayStrength * (0.35 + speedNorm * 0.65);
      const backSpeed = Math.min(10, this.carPhysics.speedKmh * 0.055);
      for (const w of [rearL, rearR]) {
        if (!w.grounded) continue;
        this.particles.spawnTireSpray(
          w.worldPos.x - fwd.x * 0.35,
          w.worldPos.y - 0.22,
          w.worldPos.z - fwd.z * 0.35,
          -fwd.x * backSpeed,
          0.35 + speedNorm * 0.85,
          -fwd.z * backSpeed,
          sprayIntensity,
          isSnowSpray
        );
      }
    }

    if (this.particleTimer >= 0.032 / vfxScale) {
      this.particleTimer = 0;

      if (this.carPhysics.surface === 'water' && this.carPhysics.speedKmh > 12) {
        for (const w of [rearL, rearR]) {
          this.particles.spawnPuff(
            w.worldPos.x,
            CITY_CONFIG.WATER_Y + 0.15,
            w.worldPos.z,
            (Math.random() - 0.5) * 3,
            2.2 + Math.random() * 1.5,
            (Math.random() - 0.5) * 3,
            0xbae6fd,
            0.35,
            1.4,
            0.55
          );
        }
      } else if (this.carPhysics.isDrifting) {
        const smokeColor = onOffroad ? 0xc2b280 : 0xe2e8f0;
        for (const w of [rearL, rearR]) {
          if (!w.grounded) continue;
          this.particles.spawnPuff(
            w.worldPos.x,
            w.worldPos.y - 0.18,
            w.worldPos.z,
            (Math.random() - 0.5) * 1.5,
            0.8 + Math.random() * 0.8,
            (Math.random() - 0.5) * 1.5,
            smokeColor,
            0.35,
            1.45,
            0.65
          );
        }
      } else if (onOffroad && this.carPhysics.speedKmh > 30) {
        const w = Math.random() < 0.5 ? rearL : rearR;
        if (w.grounded) {
          this.particles.spawnPuff(
            w.worldPos.x,
            w.worldPos.y - 0.2,
            w.worldPos.z,
            (Math.random() - 0.5) * 1.2,
            0.6 + Math.random() * 0.6,
            (Math.random() - 0.5) * 1.2,
            this.carPhysics.surface === 'sand' ? 0xd9a05b : 0xa39570,
            0.25,
            1.1,
            0.5
          );
        }
      }

      if (this.carPhysics.isBoosting) {
        const fwd = this.carPhysics.getForward();
        this.particles.spawnPuff(
          this.carPhysics.position.x - fwd.x * 2.2,
          this.carPhysics.position.y - 0.05,
          this.carPhysics.position.z - fwd.z * 2.2,
          -fwd.x * 6 + (Math.random() - 0.5) * 2,
          0.3,
          -fwd.z * 6 + (Math.random() - 0.5) * 2,
          0x38bdf8,
          0.22,
          0.55,
          0.24
        );
      }
    }

    if (this.carPhysics.isDrifting && this.skidTimer >= 0.03) {
      this.skidTimer = 0;
      for (const w of [rearL, rearR]) {
        if (w.grounded) {
          this.particles.addSkidMark(w.worldPos.x, w.worldPos.y - 0.32, w.worldPos.z, this.carPhysics.yaw);
        }
      }
    }
  }
}
