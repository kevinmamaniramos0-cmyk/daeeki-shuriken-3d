import * as THREE from 'three';

/**
 * DISPERSION GAIN — parche encapsulado del shader de transmision de three.
 * ========================================================================
 *
 * EL PROBLEMA
 * three r180 implementa KHR_materials_dispersion, pero con un spread muy corto:
 *     halfSpread = ( ior - 1.0 ) * 0.025 * dispersion
 * Con los valores del GLB (ior 1.62, dispersion 0.75) eso son ~0.012 de
 * separacion entre canales: invisible a la escala del shuriken. Cycles separa
 * mucho mas. Sin tocar esa linea no hay separacion espectral visible.
 *
 * POR QUE ShaderChunk Y NO onBeforeCompile
 * En onBeforeCompile el `shader.fragmentShader` todavia tiene los `#include`
 * SIN resolver: la linea de halfSpread aun no existe en ese string, asi que un
 * replace ahi no hace nada (comprobado). three resuelve los includes despues.
 * Dentro de r180 la unica via limpia es el ShaderChunk. Se mantiene, pero
 * encapsulada segun estas reglas:
 *
 *   - se instala UNA sola vez, con refcount;
 *   - guarda el chunk original y lo restaura al liberar el ultimo usuario;
 *   - NO cambia el comportamiento de ningun otro material: el codigo nuevo va
 *     detras de `#ifdef USE_DISPERSION_GAIN`, y ese define solo lo lleva el
 *     material al que se hace attach explicitamente. Un MeshPhysicalMaterial
 *     cualquiera compila exactamente el shader stock de three;
 *   - no requiere editar a mano ningun archivo de node_modules;
 *   - si three cambia el shader en una version futura, `install()` detecta que
 *     el patron no coincide, avisa y se desactiva sin romper nada.
 *
 * El efecto sigue siendo dispersion optica real: multiplica el halfSpread que
 * separa los tres rayos de refraccion (R/G/B con IOR distinto). No es un
 * outline cyan/magenta dibujado encima.
 */

const CHUNK_NAME = 'transmission_pars_fragment';
const DEFINE = 'USE_DISPERSION_GAIN';
const UNIFORM = 'uDispersionGain';

const SOURCE_LINE = 'float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;';

const PATCHED_LINE = [
  '#ifdef USE_DISPERSION_GAIN',
  '  float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion * uDispersionGain;',
  '#else',
  '  float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;',
  '#endif',
].join('\n');

// La declaracion va al principio del chunk, fuera del `#ifdef USE_TRANSMISSION`
// pero dentro de su propio guard: se declara solo en los materiales opt-in.
const UNIFORM_DECL = [
  '#ifdef USE_DISPERSION_GAIN',
  'uniform float uDispersionGain;',
  '#endif',
  '',
].join('\n');

let originalChunk: string | null = null;
let installed = false;
let available = true;
let refCount = 0;

/** Instala el parche global (idempotente). Devuelve false si three cambio. */
function install(): boolean {
  if (installed) return true;
  if (!available) return false;

  const chunk = THREE.ShaderChunk[CHUNK_NAME];
  if (typeof chunk !== 'string' || !chunk.includes(SOURCE_LINE)) {
    available = false;
    console.warn(
      '[dispersion-patch] El shader de transmision de three no coincide con el ' +
      'patron esperado (r180). El parche queda desactivado; el material usara ' +
      'la dispersion nativa de three.'
    );
    return false;
  }

  originalChunk = chunk;
  THREE.ShaderChunk[CHUNK_NAME] = UNIFORM_DECL + chunk.replace(SOURCE_LINE, PATCHED_LINE);
  installed = true;
  return true;
}

/** Restaura el ShaderChunk original. */
function uninstall() {
  if (!installed) return;
  THREE.ShaderChunk[CHUNK_NAME] = originalChunk as string;
  originalChunk = null;
  installed = false;
}

/**
 * Handle por material. Encapsula el opt-in, el uniform y la limpieza.
 *
 *   const h = attachDispersionGain(material, 12);
 *   h.setGain(9);
 *   h.dispose();          // quita el define y libera el refcount
 */
export function attachDispersionGain(material: any, gain: number) {
  const ok = install();
  let disposed = false;
  let shader: any = null;

  if (ok) {
    refCount++;
    material.defines = material.defines || {};
    material.defines[DEFINE] = '';

    const previousHook = material.onBeforeCompile;
    material.onBeforeCompile = function (this: any, s: any, renderer: any) {
      if (previousHook) previousHook.call(this, s, renderer);
      s.uniforms[UNIFORM] = { value: gain };
      shader = s;
    };
    material.needsUpdate = true;
  }

  return {
    get supported() { return ok; },
    get gain() { return gain; },

    setGain(value: number) {
      gain = value;
      if (shader) shader.uniforms[UNIFORM].value = value;
    },

    dispose() {
      if (disposed || !ok) return;
      disposed = true;
      if (material.defines) delete material.defines[DEFINE];
      material.onBeforeCompile = () => {};
      material.needsUpdate = true;
      shader = null;
      refCount = Math.max(0, refCount - 1);
      if (refCount === 0) uninstall();
    },
  };
}

/** Estado del parche, para el HUD y el informe. */
export function dispersionPatchStatus() {
  return { installed, available, refCount, define: DEFINE, uniform: UNIFORM };
}
