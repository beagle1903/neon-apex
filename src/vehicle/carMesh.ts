import * as THREE from 'three';
import type { CarPhysics } from './carPhysics';
import { type VehicleId, type VehicleSpec, getVehicleSpec } from './vehicleSpecs';
import {
  LIVERIES,
  type VehicleMaterialPalette,
  createVehicleMaterialPalette,
  disposeGroupGeometries,
} from './vehicleMaterials';
import { type VehicleRig, buildVehicleRig } from './vehicleBuilders';

export class CarMesh {
  readonly group = new THREE.Group();

  private readonly mats: VehicleMaterialPalette;
  private readonly rigCache = new Map<VehicleId, VehicleRig>();
  private activeRig: VehicleRig;
  private activeSpec: VehicleSpec;

  private readonly baseBodyColor = new THREE.Color();
  private readonly scorchedColor = new THREE.Color(0x272022);

  private liveryIdx = 0;
  private brakeHeat = 0;
  private activeWingPitch = 0.14;

  constructor(initialVehicle: VehicleId = 'sports') {
    const livery = LIVERIES[0];
    this.baseBodyColor.setHex(livery.body);
    this.mats = createVehicleMaterialPalette(livery);

    this.activeSpec = getVehicleSpec(initialVehicle);
    this.activeRig = this.getOrBuildRig(initialVehicle);
    this.group.add(this.activeRig.root);
  }

  private getOrBuildRig(id: VehicleId): VehicleRig {
    let rig = this.rigCache.get(id);
    if (!rig) {
      const spec = getVehicleSpec(id);
      const livery = LIVERIES[this.liveryIdx];
      rig = buildVehicleRig(spec, this.mats, livery.underglow);
      this.rigCache.set(id, rig);
    }
    return rig;
  }

  setVehicle(id: VehicleId): void {
    if (this.activeRig.id === id) return;
    this.group.remove(this.activeRig.root);
    this.activeSpec = getVehicleSpec(id);
    this.activeRig = this.getOrBuildRig(id);
    // Sync underglow color on newly activated cached rig
    this.activeRig.underglowLight.color.setHex(LIVERIES[this.liveryIdx].underglow);
    this.group.add(this.activeRig.root);
  }

  getVehicleId(): VehicleId {
    return this.activeRig.id;
  }

  getCachedVehicleCount(): number {
    return this.rigCache.size;
  }

  getActiveWingPitch(): number {
    return this.activeWingPitch;
  }

  getBrakeHeat(): number {
    return this.brakeHeat;
  }

  getLightingState(): {
    headSpotIntensity: number;
    underglowIntensity: number;
    headlightEmissive: number;
    drlEmissive: number;
  } {
    return {
      headSpotIntensity: this.activeRig.headSpotL.intensity,
      underglowIntensity: this.activeRig.underglowLight.intensity,
      headlightEmissive: this.mats.headlightMat.emissiveIntensity,
      drlEmissive: this.mats.drlMat.emissiveIntensity,
    };
  }

  getLiveryName(): string {
    return LIVERIES[this.liveryIdx].name;
  }

  cyclePaint(): string {
    this.liveryIdx = (this.liveryIdx + 1) % LIVERIES.length;
    const liv = LIVERIES[this.liveryIdx];
    this.baseBodyColor.setHex(liv.body);
    this.mats.paintMat.color.copy(this.baseBodyColor);
    this.mats.stripeMat.color.setHex(liv.stripe);
    this.mats.accentMat.color.setHex(liv.caliper);
    for (const rig of this.rigCache.values()) {
      rig.underglowLight.color.setHex(liv.underglow);
    }
    return liv.name;
  }

  sync(
    physics: CarPhysics,
    nightFactor: number,
    time: number,
    rainLightFactor = 0,
    dt = 1 / 60
  ): void {
    if (physics.vehicleId !== this.activeRig.id) {
      this.setVehicle(physics.vehicleId);
    }

    const rig = this.activeRig;
    const spec = this.activeSpec;

    this.group.position.copy(physics.position);
    this.group.quaternion.copy(physics.quaternion);
    const safeDt = Math.max(0, dt);

    // 1. Articulated Wheels + Live Double-Wishbone Suspension & Coilover Compression
    for (let i = 0; i < 4; i++) {
      const w = physics.wheels[i];
      const pivot = rig.wheelPivots[i];
      const spin = rig.wheelSpinGroups[i];
      const side = i % 2 === 0 ? -1 : 1;

      pivot.position.y = spec.wheelBaseY + w.compression * spec.wheelTravelY;
      pivot.rotation.y = w.isFront ? physics.steerAngle : 0;
      spin.rotation.x = -physics.wheelSpin;

      rig.suspensionArms[i].rotation.z = side * (0.18 - w.compression * 0.34);
      rig.coilSprings[i].scale.y = 1.15 - w.compression * 0.38;
    }

    // 2. Animated Cockpit Steering Wheel
    if (rig.steeringWheelGroup) {
      rig.steeringWheelGroup.rotation.z = physics.steerAngle * 2.4;
    }

    // 3. Active Aero GT3 Wing (frame-rate independent air brake under braking, low drag on boost)
    const targetWingPitch =
      physics.isBraking && physics.speedKmh > 45 ? 0.46 : physics.isBoosting ? 0.03 : 0.14;
    const wingLerp = safeDt > 0 ? 1 - Math.exp(-10.5 * safeDt) : 0;
    this.activeWingPitch += (targetWingPitch - this.activeWingPitch) * wingLerp;
    if (rig.activeWingBladeGroup) {
      rig.activeWingBladeGroup.rotation.x = this.activeWingPitch;
    }

    // 4. Brake Rotor Thermal Glow (frame-rate independent heating/cooling)
    const heating = physics.isBraking && physics.speedKmh > 40;
    const heatDelta = (heating ? 2.7 : -0.9) * safeDt;
    this.brakeHeat = Math.max(0, Math.min(1, this.brakeHeat + heatDelta));
    this.mats.rotorGlowMat.emissiveIntensity = this.brakeHeat * 2.4;

    // 5. Brake, Reverse & Center Rain/Brake Strobe
    this.mats.brakeLightMat.emissiveIntensity = physics.isBraking ? 3.6 : 0.8 + nightFactor * 0.55;
    const brakeStrobe = physics.isBraking && Math.sin(time * 28) > 0;
    const rainStrobe = rainLightFactor > 0.25 && Math.sin(time * 10) > 0;
    this.mats.f1RainLightMat.emissiveIntensity = brakeStrobe
      ? 3.5
      : rainStrobe
        ? 2.2 * rainLightFactor
        : nightFactor * 0.4;
    this.mats.reverseLightMat.emissiveIntensity = physics.gear === 'R' ? 3.0 : 0;

    // Bus LED destination board glows brighter at dusk/night
    this.mats.busDestMat.emissiveIntensity = physics.isWrecked ? 0.2 : 1.45 + nightFactor * 1.1;

    // 6. Progressive Visual Damage (scorch, dull clearcoat, bent bumper/wing/hood)
    const dmg = physics.damage / 100;
    this.mats.paintMat.color.copy(this.baseBodyColor).lerp(this.scorchedColor, dmg * 0.52);
    this.mats.paintMat.roughness = 0.16 + dmg * 0.62;
    this.mats.paintMat.clearcoat = Math.max(0.08, 1.0 - dmg * 0.85);
    this.mats.paintMat.metalness = Math.max(0.12, 0.55 - dmg * 0.38);

    const bend = Math.max(0, (dmg - 0.22) / 0.78);
    if (rig.wingAssembly) {
      rig.wingAssembly.rotation.z = bend * 0.18;
      rig.wingAssembly.rotation.x = -bend * 0.1;
    }
    if (rig.frontSplitterGroup) {
      rig.frontSplitterGroup.rotation.z = -bend * 0.14;
      rig.frontSplitterGroup.position.y = rig.frontSplitterRestY - bend * 0.06;
    }
    if (rig.hoodVentMesh) {
      rig.hoodVentMesh.rotation.x = rig.hoodVentRestRotX + bend * 0.3;
      rig.hoodVentMesh.position.y = rig.hoodVentRestY + bend * 0.09;
    }
    if (rig.rearDamageGroup) {
      rig.rearDamageGroup.rotation.z = bend * 0.08;
      rig.rearDamageGroup.position.y = rig.rearDamageRestY - bend * 0.03;
    }

    // 7. Auto Headlights & Underglow (decouple daytime low-visibility lens/DRL glow from night beams)
    const lensGlow = Math.min(1, Math.max(nightFactor, rainLightFactor * 0.75));
    const nightBeam = nightFactor > 0.22 ? ((nightFactor - 0.22) / 0.78) * 26 : 0;
    const stormMistBeam = rainLightFactor > 0.88 ? ((rainLightFactor - 0.88) / 0.12) * 2.2 : 0;
    const beamPower = Math.max(nightBeam, stormMistBeam);
    const rightFlicker = dmg > 0.55 && Math.sin(time * 34) > 0.35 ? 0.15 : 1;
    rig.headSpotL.intensity = physics.isWrecked ? 0 : beamPower;
    rig.headSpotR.intensity = physics.isWrecked ? 0 : beamPower * rightFlicker;
    this.mats.headlightMat.emissiveIntensity = physics.isWrecked ? 0.1 : 1.2 + lensGlow * 2.4;
    this.mats.drlMat.emissiveIntensity = physics.isWrecked ? 0.15 : 1.6 + lensGlow * 1.5;
    rig.underglowLight.intensity = physics.isWrecked
      ? 0
      : nightFactor > 0.25
        ? ((nightFactor - 0.25) / 0.75) * 3.0 + (physics.isBoosting ? 2.0 : 0)
        : physics.isBoosting
          ? 2.2
          : 0;

    // 8. Multi-layered Boost Exhaust Flames
    for (let i = 0; i < rig.boostFlames.length; i++) {
      const outer = rig.boostFlames[i];
      const inner = rig.boostInnerFlames[i];
      outer.visible = physics.isBoosting;
      inner.visible = physics.isBoosting;
      if (physics.isBoosting) {
        const flicker = 0.78 + Math.sin(time * 52 + i * 2.1) * 0.38;
        outer.scale.set(1, flicker, 1);
        inner.scale.set(1, flicker * 0.85, 1);
      }
    }
  }

  dispose(): void {
    for (const rig of this.rigCache.values()) {
      this.group.remove(rig.root);
      disposeGroupGeometries(rig.root);
    }
    this.rigCache.clear();
    this.mats.dispose();
  }
}
