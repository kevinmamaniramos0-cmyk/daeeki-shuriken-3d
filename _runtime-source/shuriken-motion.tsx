/**
 * shuriken-motion — V0.2.6
 *
 * Máquina de estados de motion + transición de material matte→glass para el
 * Shuriken Golden Experience.
 *
 * QUÉ **NO** HACE (a propósito):
 *   · no crea un RAF propio            → el host llama a update(dt)
 *   · no llama a mixer.update()        → salvo ownsMixerUpdate:true
 *   · no registra listeners de DOM, wheel, scroll ni resize
 *   · no toca MASTER_SCROLL            → el scroll baseline es del host
 *   · no toca pointer/grab/offsets     → viven en un nodo padre del host
 *   · no toca cámara, DPR, quality tiers, fallback ni framing
 *
 * Sólo controla tres acciones (INTRO_Appear, LOOP_Spin, ACCENT_Pulse), el
 * calendario de acentos y los parámetros numéricos del material durante la
 * intro. Todo lo demás es responsabilidad del runtime que lo hospeda.
 */

export const CLIP = {
  INTRO: 'INTRO_Appear',
  LOOP: 'LOOP_Spin',
  ACCENT: 'ACCENT_Pulse',
};

/**
 * Estado MATTE del inicio de la intro. Es el ÚNICO look que no viene del GLB.
 *
 * El destino de la transición NO está aquí: se captura del material cargado, así
 * que el glass aprobado nunca queda duplicado en JS y no puede desincronizarse
 * del asset. Si el GLB cambia el glass, la transición sigue aterrizando en él.
 *
 * EPS_DEFINE: three.js activa USE_TRANSMISSION / USE_DISPERSION con
 * `transmission > 0` y `dispersion > 0` (verificado en three r185,
 * build/three.module.js). Cruzar el cero a mitad de intro recompilaría el shader
 * y produciría un tirón. Por eso arrancan en un épsilon, no en cero: visualmente
 * es idéntico a cero y mantiene los defines estables durante todo el clip.
 */
const EPS_DEFINE = 1e-4;

export const MATTE_INTRO_STATE = {
  color: 0x050505,
  roughness: 0.62,
  metalness: 0.0,
  transmission: EPS_DEFINE,
  dispersion: EPS_DEFINE,
  ior: 1.5,
  envMapIntensity: 0.18,
  specularIntensity: 0.35,
};

// Propiedades numéricas que se interpolan. `thickness`, `attenuationDistance` y
// `attenuationColor` se dejan en su valor final: sin transmisión no se ven, y
// moverlas no aporta nada.
const LERP_SCALARS = ['roughness', 'metalness', 'transmission', 'dispersion',
  'ior', 'envMapIntensity', 'specularIntensity'];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

/** PRNG determinista: mismo seed => misma secuencia de acentos, depurable. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createShurikenMotion({
  THREE,
  mixer,
  animations,
  root,
  material = null,
  materialName = 'MAT_GLASS_Shuriken',
  reducedMotion = false,
  seed = 0x5EED,
  accentIntervalRange = [5, 9],
  introToLoopCrossfade = 0.25,
  // ventana de la transición de material, en fracción de la duración de la intro
  materialWindow = [0.10, 0.92],
  ownsMixerUpdate = false,
} = {}) {
  if (!THREE) throw new Error('shuriken-motion: falta THREE');
  if (!mixer) throw new Error('shuriken-motion: falta mixer');

  // ---------------------------------------------------------------- clips
  const byName = new Map((animations || []).map((c) => [c.name, c]));
  const missing = Object.values(CLIP).filter((n) => !byName.has(n));
  if (missing.length) {
    throw new Error(`shuriken-motion: faltan clips en el GLB: ${missing.join(', ')}`);
  }

  const act = {};
  for (const key of Object.keys(CLIP)) {
    const a = mixer.clipAction(byName.get(CLIP[key]), root);
    a.enabled = true;
    act[key] = a;
  }
  act.INTRO.setLoop(THREE.LoopOnce, 1); act.INTRO.clampWhenFinished = true;
  act.ACCENT.setLoop(THREE.LoopOnce, 1); act.ACCENT.clampWhenFinished = true;
  act.LOOP.setLoop(THREE.LoopRepeat, Infinity);

  const introDuration = byName.get(CLIP.INTRO).duration;

  // ---------------------------------------------------------------- material
  let mat = material;
  if (!mat && root) {
    root.traverse((o) => {
      if (!mat && o.isMesh && o.material && o.material.name === materialName) mat = o.material;
    });
  }

  // El destino se captura ANTES de tocar nada: es el glass aprobado tal cual
  // viene del GLB (más lo que el host ya le haya configurado, p. ej. envMap).
  const GLASS = mat ? captureGlass(mat) : null;

  function captureGlass(m) {
    const out = { color: m.color ? m.color.clone() : null };
    for (const k of LERP_SCALARS) if (typeof m[k] === 'number') out[k] = m[k];
    return out;
  }

  /** k=0 → matte, k=1 → glass aprobado exacto. */
  function applyMaterial(k) {
    if (!mat || !GLASS) return;
    if (k >= 1) { restoreGlass(); return; }
    const u = smoothstep(k);
    if (GLASS.color && mat.color) {
      const c = new THREE.Color(MATTE_INTRO_STATE.color);
      mat.color.setRGB(c.r + (GLASS.color.r - c.r) * u,
        c.g + (GLASS.color.g - c.g) * u,
        c.b + (GLASS.color.b - c.b) * u);
    }
    for (const key of LERP_SCALARS) {
      if (typeof GLASS[key] !== 'number') continue;
      const from = typeof MATTE_INTRO_STATE[key] === 'number'
        ? MATTE_INTRO_STATE[key] : GLASS[key];
      let v = from + (GLASS[key] - from) * u;
      // los defines nunca cruzan cero: sin recompilaciones a mitad de intro
      if ((key === 'transmission' || key === 'dispersion') && v < EPS_DEFINE) v = EPS_DEFINE;
      mat[key] = v;
    }
    // sin needsUpdate: sólo cambian uniforms, los defines siguen fijos
  }

  /** Restaura los valores capturados VERBATIM, no el resultado del lerp. */
  function restoreGlass() {
    if (!mat || !GLASS) return;
    if (GLASS.color && mat.color) mat.color.copy(GLASS.color);
    for (const key of LERP_SCALARS) {
      if (typeof GLASS[key] === 'number') mat[key] = GLASS[key];
    }
  }

  // ---------------------------------------------------------------- estado
  const rand = mulberry32(seed);
  const [ACC_MIN, ACC_MAX] = accentIntervalRange;
  let mode = 'idle';          // idle | intro | loop | scroll | static
  let introElapsed = 0;
  let accentTimer = 0;
  let accentActive = false;
  let disposed = false;

  const nextAccentDelay = () => ACC_MIN + rand() * (ACC_MAX - ACC_MIN);

  /**
   * Evalúa el mixer con dt=0 para que el grafo quede en la pose del clip en el
   * mismo instante en que se cambia de modo. Sin esto el host puede llegar a
   * pintar un frame con la pose de reposo antes de su primer update(), y la
   * intro arranca con un pop de ~0.95 m (medido en web-test/motion-test.js).
   * dt=0 no avanza tiempo: sólo aplica, así que es seguro aunque el host sea
   * quien llama a mixer.update().
   */
  const flush = () => mixer.update(0);

  function stopOwnActions() {
    for (const key of Object.keys(CLIP)) {
      act[key].stop();
      act[key].enabled = false;
    }
    accentActive = false;
  }

  function enterLoop({ fadeFrom = null } = {}) {
    // El acento y el loop tienen tracks DISJUNTOS (verificado en
    // qa/verify_clips.py), así que el acento no puede arrastrar al loop.
    act.LOOP.enabled = true;
    act.LOOP.setEffectiveWeight(1);
    act.LOOP.paused = false;
    if (fadeFrom) {
      act.LOOP.reset().play();
      fadeFrom.crossFadeTo(act.LOOP, introToLoopCrossfade, false);
    } else {
      act.LOOP.play();
    }
    mode = 'loop';
    accentTimer = nextAccentDelay();
  }

  function onAccentFinished(e) {
    if (e.action === act.ACCENT) {
      act.ACCENT.stop();
      act.ACCENT.enabled = false;
      accentActive = false;
      accentTimer = nextAccentDelay();
    } else if (e.action === act.INTRO && mode === 'intro') {
      applyMaterial(1);
      enterLoop({ fadeFrom: act.INTRO });
    }
  }
  mixer.addEventListener('finished', onAccentFinished);

  // ---------------------------------------------------------------- API
  const api = {
    get mode() { return mode; },
    get accentPending() { return accentTimer; },
    get isAccentPlaying() { return accentActive; },
    /** Para el demand rendering del host: no crea ningún bucle propio. */
    get needsContinuousRender() {
      return !disposed && (mode === 'intro' || mode === 'loop');
    },
    material: () => mat,
    glassTarget: () => GLASS,

    /**
     * 'intro'  → reproduce INTRO_Appear una vez y encadena LOOP_Spin
     * 'loop'   → entra directo al bucle (NUNCA re-lanza la intro)
     * 'scroll' → corta intro/loop/accent; MASTER_SCROLL es del host
     * 'static' → pose de reposo, sin autoplay
     */
    setMode(next) {
      if (disposed || next === mode) return api;
      if (next === 'intro') {
        if (reducedMotion) return api.setMode('static');
        stopOwnActions();
        introElapsed = 0;
        applyMaterial(0);
        act.INTRO.enabled = true;
        act.INTRO.reset().setEffectiveWeight(1).play();
        mode = 'intro';
        flush();
      } else if (next === 'loop') {
        if (reducedMotion) return api.setMode('static');
        stopOwnActions();
        applyMaterial(1);            // fuera de la intro el glass es el aprobado
        enterLoop();
        flush();
      } else if (next === 'scroll') {
        // Prioridad absoluta: nada del módulo sigue avanzando por debajo.
        stopOwnActions();
        applyMaterial(1);
        mode = 'scroll';
      } else if (next === 'static') {
        stopOwnActions();
        applyMaterial(1);
        mode = 'static';
        flush();
      } else {
        throw new Error(`shuriken-motion: modo desconocido "${next}"`);
      }
      return api;
    },

    /** Llamar desde el RAF del host. dt en segundos. */
    update(dt) {
      if (disposed) return;
      if (ownsMixerUpdate) mixer.update(dt);
      if (mode === 'intro') {
        introElapsed += dt;
        const [w0, w1] = materialWindow;
        const span = Math.max(1e-6, (w1 - w0) * introDuration);
        applyMaterial((introElapsed - w0 * introDuration) / span);
      } else if (mode === 'loop' && !accentActive) {
        accentTimer -= dt;
        if (accentTimer <= 0) {
          act.ACCENT.enabled = true;
          act.ACCENT.reset().setEffectiveWeight(1).play();
          accentActive = true;
        }
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.removeEventListener('finished', onAccentFinished);
      stopOwnActions();
      restoreGlass();
      for (const key of Object.keys(CLIP)) mixer.uncacheAction(byName.get(CLIP[key]), root);
      mode = 'idle';
    },
  };

  // Reduced motion: sin autoplay de nada. El scroll manual del host sigue
  // funcionando porque MASTER_SCROLL no pasa por aquí.
  if (reducedMotion) api.setMode('static');

  return api;
}
