import * as THREE from 'three';
import { OPTICAL_IRIDESCENT_GLASS } from "./baseline";
import { attachDispersionGain } from "./dispersion-patch";

/**
 * GLASS RUNTIME — preset OPTICAL_IRIDESCENT_GLASS
 * ===============================================
 *
 * Recibe materiales que YA existen (los que GLTFLoader construyo a partir del
 * GLB) y los mejora. No crea materiales desde cero, no conoce el shuriken, y no
 * depende de la geometria: funciona con cualquier modelo cuyo material traiga
 * transmission.
 *
 * Contrato con los valores de origen:
 *   - lo que el GLB trae (transmission, ior, dispersion, attenuationColor,
 *     attenuationDistance) se PRESERVA y se usa como baseline;
 *   - lo que no trae cae al fallback del preset;
 *   - todos los valores originales quedan guardados intactos en
 *     material.userData.glbSource, y `restore()` los devuelve;
 *   - los overrides son explicitos y estan listados en baseline.js.
 *
 * Seleccion de materiales: `collectGlassMaterials(root, pattern)` es opt-in.
 * El patron MAT_GLASS_* se pasa explicitamente desde la experiencia; el runtime
 * no lo aplica por su cuenta.
 */

const SIDES = {
  FrontSide: THREE.FrontSide,
  BackSide: THREE.BackSide,
  DoubleSide: THREE.DoubleSide,
};

/**
 * Recorre un objeto y devuelve los materiales unicos cuyo nombre casa con
 * `pattern`. Pasar `null` devuelve todos los materiales con transmision.
 */
export function collectGlassMaterials(root: any, pattern: RegExp | null = null) {
  const found = new Set();
  root.traverse((object: any) => {
    if (!object.isMesh) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material) continue;
      const matches = pattern
        ? pattern.test(material.name || '')
        : (material.transmission || 0) > 0;
      if (matches) found.add(material);
    }
  });
  return [...found];
}

export class GlassRuntime {
  declare preset: any
  declare materials: any[]
  declare _dispersionHandles: any[]
  declare _dispersionGain: number

  /**
   * @param {object} preset - por defecto OPTICAL_IRIDESCENT_GLASS de baseline.js
   */
  constructor(preset: any = OPTICAL_IRIDESCENT_GLASS) {
    this.preset = preset;
    this.materials = [] as any[];
    this._dispersionHandles = [] as any[];
    this._dispersionGain = preset.overrides.dispersionGain;
  }

  get name() { return this.preset.name; }
  get dispersionGain() { return this._dispersionGain; }

  /**
   * Aplica el preset a una lista de materiales ya existentes.
   * @param {THREE.MeshPhysicalMaterial[]} materials
   */
  enhance(materials: any[]) {
    const { preserveFromSource, overrides } = this.preset;

    for (const material of materials) {
      if (!material.isMeshPhysicalMaterial) {
        console.warn(`[GlassRuntime] "${material.name}" no es MeshPhysicalMaterial; se omite.`);
        continue;
      }

      // --- 1. congelar lo que venia del GLB, una sola vez ---------------
      if (!material.userData.glbSource) {
        material.userData.glbSource = Object.freeze({
          color: material.color.getHex(),
          metalness: material.metalness,
          roughness: material.roughness,
          transmission: material.transmission,
          ior: material.ior,
          thickness: material.thickness,
          dispersion: material.dispersion,
          attenuationColor: material.attenuationColor.getHex(),
          attenuationDistance: material.attenuationDistance,
          iridescence: material.iridescence,
          envMapIntensity: material.envMapIntensity,
          side: material.side,
          hasTextures: !!(material.map || material.normalMap || material.roughnessMap),
        });
      }
      const source = material.userData.glbSource;

      // --- 2. baseline: lo del GLB manda; el preset solo rellena huecos --
      material.transmission = firstDefined(source.transmission, preserveFromSource.transmission);
      material.ior = firstDefined(source.ior, preserveFromSource.ior);
      material.dispersion = firstDefined(source.dispersion, preserveFromSource.dispersion);
      material.attenuationDistance = isFiniteNumber(source.attenuationDistance)
        ? source.attenuationDistance
        : preserveFromSource.attenuationDistance;
      material.attenuationColor.setHex(
        source.attenuationColor != null ? source.attenuationColor : preserveFromSource.attenuationColor
      );

      // --- 3. overrides explicitos --------------------------------------
      material.color.setHex(overrides.color);
      material.metalness = overrides.metalness;
      material.roughness = overrides.roughness;
      material.thickness = overrides.thickness;

      material.iridescence = overrides.iridescence;
      material.iridescenceIOR = overrides.iridescenceIOR;
      material.iridescenceThicknessRange = [...overrides.iridescenceThicknessRange];

      material.specularIntensity = overrides.specularIntensity;
      material.specularColor.setHex(overrides.specularColor);
      material.envMapIntensity = overrides.envMapIntensity;

      material.side = (SIDES as any)[this.preset.side];
      material.transparent = this.preset.transparent;
      material.depthWrite = this.preset.depthWrite;
      material.needsUpdate = true;

      // --- 4. dispersion gain (opt-in por material) ---------------------
      this._dispersionHandles.push(attachDispersionGain(material, this._dispersionGain));
      this.materials.push(material);
    }

    return this;
  }

  /** Rango visual recomendado provisional: 9-12. */
  setDispersionGain(value: number) {
    this._dispersionGain = value;
    for (const handle of this._dispersionHandles) handle.setGain(value);
  }

  /** Setter generico para look-dev. Cambiarlo rompe el baseline a proposito. */
  set(property: string, value: any) {
    for (const material of this.materials) {
      const current = material[property];
      if (current && current.isColor) current.set(value);
      else material[property] = value;
    }
  }

  /** Valores del GLB tal y como llegaron, para el HUD y para verificar. */
  getSourceValues() {
    return this.materials.map((m: any) => ({ name: m.name, ...m.userData.glbSource }));
  }

  /** Devuelve los materiales al estado exacto del GLB. */
  restore() {
    for (const material of this.materials) {
      const source = material.userData.glbSource;
      if (!source) continue;
      material.color.setHex(source.color);
      material.metalness = source.metalness;
      material.roughness = source.roughness;
      material.transmission = source.transmission;
      material.ior = source.ior;
      material.thickness = source.thickness;
      material.dispersion = source.dispersion;
      material.attenuationColor.setHex(source.attenuationColor);
      material.attenuationDistance = source.attenuationDistance;
      material.iridescence = source.iridescence;
      material.envMapIntensity = source.envMapIntensity;
      material.side = source.side;
      material.needsUpdate = true;
    }
  }

  dispose() {
    for (const handle of this._dispersionHandles) handle.dispose();
    this._dispersionHandles.length = 0;
    this.materials.length = 0;
  }
}

function firstDefined(a: any, b: any) { return a === undefined || a === null ? b : a; }
function isFiniteNumber(v: any) { return typeof v === 'number' && Number.isFinite(v); }
