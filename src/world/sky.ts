import * as THREE from 'three';
import { SHADOW_MAP_SIZES, type ShadowQuality } from '../game/settings';
import type { WeatherAtmosphere } from './weather';

export class SkySystem {
  readonly sunLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly skyDome: THREE.Mesh;
  readonly stars: THREE.Points;

  // Start in crisp golden-blue late morning
  timeOfDay = 0.36;
  nightFactor = 0;

  private readonly fog: THREE.FogExp2;
  private readonly scene: THREE.Scene;
  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunGlow: { value: number };
  };

  // Day / Sunset / Night color palettes
  private readonly dayTop = new THREE.Color(0x2b7de9);
  private readonly dayHorizon = new THREE.Color(0xbce3ff);
  private readonly dayBottom = new THREE.Color(0x7c9eb8);

  private readonly sunsetTop = new THREE.Color(0x2e2968);
  private readonly sunsetHorizon = new THREE.Color(0xff8c52);
  private readonly sunsetBottom = new THREE.Color(0x52394a);

  private readonly nightTop = new THREE.Color(0x070d1f);
  private readonly nightHorizon = new THREE.Color(0x182b52);
  private readonly nightBottom = new THREE.Color(0x0d1526);

  private readonly daySun = new THREE.Color(0xfff6e5);
  private readonly sunsetSun = new THREE.Color(0xff9b54);
  private readonly nightMoon = new THREE.Color(0x93c5fd);

  private readonly overcastDayTop = new THREE.Color(0x46556a);
  private readonly overcastDayHorizon = new THREE.Color(0x8394a8);
  private readonly overcastDayBottom = new THREE.Color(0x4e5c6d);

  private readonly overcastNightTop = new THREE.Color(0x050814);
  private readonly overcastNightHorizon = new THREE.Color(0x111a2e);
  private readonly overcastNightBottom = new THREE.Color(0x080d18);

  private readonly snowHorizonTint = new THREE.Color(0xcbdbe9);
  private readonly lightningColor = new THREE.Color(0xe0f2fe);

  private readonly tmpTop = new THREE.Color();
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpBottom = new THREE.Color();
  private readonly tmpOvercastTop = new THREE.Color();
  private readonly tmpOvercastHorizon = new THREE.Color();
  private readonly tmpOvercastBottom = new THREE.Color();
  private readonly tmpWhite = new THREE.Color(0xffffff);
  private readonly tmpGroundDay = new THREE.Color(0x646e78);
  private readonly tmpGroundSunset = new THREE.Color(0x6e4a44);
  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpLightDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.fog = new THREE.FogExp2(0xbce3ff, 0.00085);
    scene.fog = this.fog;
    scene.background = this.dayHorizon.clone();

    // 1. Procedural PBR Environment Map so metallic car paint, chrome, glass skyscrapers & water reflect sky/horizon instead of black!
    this.setupEnvironmentMap(renderer);

    // 2. Atmospheric Gradient Sky Dome with soft solar halo
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
      uSunDir: { value: new THREE.Vector3(0.5, 0.5, -0.3).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4cc) },
      uSunGlow: { value: 1.0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunGlow;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(uHorizonColor, uBottomColor, pow(clamp(-h, 0.0, 1.0), 0.6));

          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 12.0) * 0.32 * uSunGlow;
          float disc = smoothstep(0.9975, 0.9992, sunDot) * 1.4 * uSunGlow;
          col += uSunColor * (halo + disc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1450, 24, 16), skyMat);
    scene.add(this.skyDome);

    // 3. Hemisphere Sky-to-Ground Bounce Light (keeps shadows vibrant, never crushed pitch-black)
    this.hemiLight = new THREE.HemisphereLight(0xd8eeff, 0x5c6670, 1.15);
    scene.add(this.hemiLight);

    // 4. Primary Sun / Moon Directional Light with crisp soft shadows
    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 96;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.05;
    this.sunLight.shadow.radius = 2.5;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 5. Opposite Atmospheric Rim / Fill Light (lifts shaded rear of car & skyscraper canyons)
    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    scene.add(this.fillLight);
    scene.add(this.fillLight.target);

    // 6. Starfield Dome for Night Driving
    const starCount = 600;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.1 + Math.random() * 0.9);
      const r = 1280;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xf1f5f9,
      size: 4.0,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    scene.add(this.stars);
  }

  setShadowQuality(quality: ShadowQuality): void {
    const enabled = quality !== 'off';
    this.sunLight.castShadow = enabled;
    if (!enabled) return;

    const targetSize = SHADOW_MAP_SIZES[quality];
    if (this.sunLight.shadow.mapSize.width !== targetSize) {
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.mapSize.set(targetSize, targetSize);
      this.sunLight.shadow.needsUpdate = true;
    }
  }

  private setupEnvironmentMap(renderer: THREE.WebGLRenderer): void {
    // Build a clean studio/sky reflection cubemap via PMREMGenerator (zero external HDR assets!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();

    const envSky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `
          varying vec3 vPos;
          void main() {
            vPos = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vPos;
          void main() {
            float y = vPos.y;
            vec3 sky = mix(vec3(0.88, 0.94, 1.0), vec3(0.28, 0.56, 0.95), clamp(y, 0.0, 1.0));
            vec3 ground = mix(vec3(0.62, 0.66, 0.72), vec3(0.24, 0.28, 0.34), clamp(-y, 0.0, 1.0));
            vec3 col = y >= 0.0 ? sky : ground;
            // Bright specular sky highlight band for crisp car bodywork sheen
            float band = exp(-abs(y - 0.14) * 14.0) * 0.45;
            col += vec3(1.0, 0.97, 0.9) * band;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    envScene.add(envSky);

    const envRT = pmrem.fromScene(envScene, 0.03);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();
    envSky.geometry.dispose();
    (envSky.material as THREE.Material).dispose();
  }

  cyclePreset(): void {
    // Morning -> High Noon -> Golden Sunset -> Clear Moonlit Night
    const presets = [0.35, 0.5, 0.74, 0.95];
    const next = presets.find((p) => p > this.timeOfDay + 0.04) ?? presets[0];
    this.timeOfDay = next;
  }

  getTimeLabel(): string {
    const hours = Math.floor(this.timeOfDay * 24) % 24;
    const mins = Math.floor((this.timeOfDay * 24 - hours) * 60);
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  update(dt: number, anchorPos: THREE.Vector3, weather?: WeatherAtmosphere): void {
    this.timeOfDay = (this.timeOfDay + dt / 280) % 1;

    const fogFactor = weather?.fogFactor ?? 0;
    const overcastFactor = weather?.overcastFactor ?? 0;
    const snowFactor = weather?.snowFactor ?? 0;
    const lightningFlash = weather?.lightningFlash ?? 0;

    const sunAngle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle);
    const sunZ = -0.42;

    const dayFactor = Math.max(0, Math.min(1, (sunY + 0.06) / 0.42));
    const sunsetFactor = Math.max(0, 1 - Math.abs(sunY - 0.05) / 0.3);
    this.nightFactor = 1 - dayFactor;

    // Blend gradient sky colors smoothly across Day -> Golden Sunset -> Moonlit Night
    this.tmpTop
      .copy(this.nightTop)
      .lerp(this.dayTop, dayFactor)
      .lerp(this.sunsetTop, sunsetFactor * 0.75);
    this.tmpHorizon
      .copy(this.nightHorizon)
      .lerp(this.dayHorizon, dayFactor)
      .lerp(this.sunsetHorizon, sunsetFactor * 0.85);
    this.tmpBottom
      .copy(this.nightBottom)
      .lerp(this.dayBottom, dayFactor)
      .lerp(this.sunsetBottom, sunsetFactor * 0.7);

    // Apply weather overcast/fog desaturation coherently across Day, Sunset & Night
    if (overcastFactor > 0.001 || fogFactor > 0.001 || snowFactor > 0.001) {
      this.tmpOvercastTop.copy(this.overcastNightTop).lerp(this.overcastDayTop, dayFactor);
      this.tmpOvercastHorizon
        .copy(this.overcastNightHorizon)
        .lerp(this.overcastDayHorizon, dayFactor)
        .lerp(this.snowHorizonTint, snowFactor * dayFactor * 0.48);
      this.tmpOvercastBottom.copy(this.overcastNightBottom).lerp(this.overcastDayBottom, dayFactor);

      this.tmpTop.lerp(this.tmpOvercastTop, Math.min(0.92, overcastFactor * 0.88));
      this.tmpHorizon.lerp(
        this.tmpOvercastHorizon,
        Math.min(0.94, overcastFactor * 0.8 + fogFactor * 0.26)
      );
      this.tmpBottom.lerp(this.tmpOvercastBottom, Math.min(0.9, overcastFactor * 0.85));
    }

    // Storm lightning illumination pulse across the sky dome & horizon
    if (lightningFlash > 0.001) {
      this.tmpTop.lerp(this.lightningColor, lightningFlash * 0.58);
      this.tmpHorizon.lerp(this.lightningColor, lightningFlash * 0.46);
    }

    this.skyUniforms.uTopColor.value.copy(this.tmpTop);
    this.skyUniforms.uHorizonColor.value.copy(this.tmpHorizon);
    this.skyUniforms.uBottomColor.value.copy(this.tmpBottom);

    this.tmpSunDir.set(sunX, sunY, sunZ).normalize();
    this.skyUniforms.uSunDir.value.copy(this.tmpSunDir);
    this.skyUniforms.uSunColor.value.copy(this.daySun).lerp(this.sunsetSun, sunsetFactor * 0.9);
    const baseSunGlow = Math.max(0, Math.min(1, (sunY + 0.14) / 0.3));
    this.skyUniforms.uSunGlow.value =
      baseSunGlow * (1 - overcastFactor * 0.88) * (1 - fogFactor * 0.55);

    // Fog matches horizon seamlessly and thickens strongly in Fog/Rain/Storm/Snow
    this.fog.color.copy(this.tmpHorizon);
    (this.scene.background as THREE.Color).copy(this.tmpHorizon);
    const baseFogDensity = 0.00082 + sunsetFactor * 0.00025 + this.nightFactor * 0.00035;
    this.fog.density = baseFogDensity + fogFactor * 0.0048 + overcastFactor * 0.00045;

    // Environment reflections stay vibrant in clear weather and dim smoothly in storms
    const baseEnv = 0.36 + dayFactor * 0.62 + sunsetFactor * 0.15;
    this.scene.environmentIntensity = baseEnv * (1 - overcastFactor * 0.42) + lightningFlash * 0.45;

    // Texel-snap shadow anchor so shadows never shimmer when moving
    const snap = 2.0;
    const sx = Math.round(anchorPos.x / snap) * snap;
    const sy = Math.round(anchorPos.y / snap) * snap;
    const sz = Math.round(anchorPos.z / snap) * snap;

    // Keep primary directional light elevated enough for clean shadows (switches to cool moonlight at night)
    const dirY = Math.max(0.32, Math.abs(sunY));
    const dirX = sunY >= 0 ? sunX : -sunX;
    this.tmpLightDir.set(dirX, dirY, sunZ).normalize();

    this.sunLight.position.set(sx, sy, sz).addScaledVector(this.tmpLightDir, 180);
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.target.updateMatrixWorld();

    this.sunLight.color
      .copy(this.nightMoon)
      .lerp(this.daySun, dayFactor)
      .lerp(this.sunsetSun, sunsetFactor * 0.8)
      .lerp(this.lightningColor, lightningFlash * 0.75);
    const baseSunIntensity = 0.72 + dayFactor * 1.55 + sunsetFactor * 0.25;
    this.sunLight.intensity = baseSunIntensity * (1 - overcastFactor * 0.56) + lightningFlash * 2.4;

    // Opposite fill light prevents black backsides on car & skyscrapers
    this.fillLight.position.set(
      sx - this.tmpLightDir.x * 120,
      sy + 75,
      sz - this.tmpLightDir.z * 120
    );
    this.fillLight.target.position.set(sx, sy, sz);
    this.fillLight.target.updateMatrixWorld();
    this.fillLight.color.copy(this.tmpHorizon).lerp(this.tmpWhite, 0.35);
    const baseFillIntensity = 0.42 + dayFactor * 0.38 + sunsetFactor * 0.25;
    this.fillLight.intensity =
      baseFillIntensity * (1 - overcastFactor * 0.28) + lightningFlash * 1.05;

    // Hemisphere sky/ground bounce stays generous at sunset & night so roads & cars remain clearly readable
    this.hemiLight.color.copy(this.tmpHorizon).lerp(this.tmpWhite, 0.28);
    this.hemiLight.groundColor
      .setHex(0x283548)
      .lerp(this.tmpGroundDay, dayFactor)
      .lerp(this.tmpGroundSunset, sunsetFactor * 0.5);
    const baseHemiIntensity = 0.72 + dayFactor * 0.55 + sunsetFactor * 0.18;
    this.hemiLight.intensity =
      baseHemiIntensity * (1 - overcastFactor * 0.22) + lightningFlash * 0.9;

    // Sky dome & stars follow player anchor; stars hide behind overcast cloud decks and fog
    this.skyDome.position.copy(anchorPos);
    this.stars.position.copy(anchorPos);
    const starVis = Math.max(0, 1 - overcastFactor * 1.15 - fogFactor * 0.85);
    (this.stars.material as THREE.PointsMaterial).opacity =
      Math.max(0, (this.nightFactor - 0.18) / 0.82) * starVis;
  }
}
