/**
 * BASELINE LOCK — Shuriken Optical Iridescent Glass
 * =================================================
 *
 * Estado visual congelado. Todo numero que afecta al look vive aqui y solo
 * aqui. Los modulos de runtime leen de este archivo; no llevan constantes
 * propias. Para volver exactamente al look aprobado basta con no tocar este
 * archivo (o revertirlo).
 *
 * El GLB NO se modifica nunca. Se lee, se preservan sus valores en
 * `material.userData.glbSource`, y encima se aplican overrides explicitos.
 */

export const BASELINE_ID = 'shuriken-optical-glass-baseline-01';

/**
 * PRODUCTION BASELINE 01
 * ======================
 * Deriva de baseline-01. Corrige UNICAMENTE el blowout de CAM_Hero + MASTER_SCROLL
 * en el tramo de acercamiento (p ~ 0.35 - 0.60). El material sigue congelado.
 *
 * DIAGNOSTICO MEDIDO (966x922, CAM_Hero, % de pixeles con RGB >= 250):
 *   transmission = 0   -> clipping 0.00 %   la refraccion es el 100 % de la causa
 *   envMapIntensity 0  -> sin cambio        la reflexion/IBL no aporta nada
 *   exposure 1.08->0.55-> 4.79 -> 4.37 %    la exposicion es casi impotente
 *   bloom OFF          -> 4.79 -> 4.63 %    no causa el clip, pero lo esparce
 *   dispersion 0       -> 4.79 -> 5.34 %    la dispersion AYUDA, no perjudica
 *
 * CAUSA: los strips estrechos de alta energia (rim 13.0, key 7.0, topBar 5.0,
 * sideCard 4.0) estan authored para verse por REFLEXION, como streaks finos a
 * angulo rasante. Cuando CAM_Hero se acerca con su fov de 48.5 grados, esos
 * mismos strips caen dentro del cono de REFRACCION de una cara ancha de hoja y
 * se leen como areas planas a 7-13x por encima del blanco. ACES no puede
 * recuperar eso a ninguna exposicion razonable.
 *
 * FIX: rodilla suave aplicada SOLO a la copia del environment que alimenta la
 * REFRACCION. El PMREM que alimenta la REFLEXION sigue usando el HDR completo,
 * asi que los streaks especulares del look aprobado no se tocan. Es la opcion B
 * de la prioridad (energia del highlight del environment), authored y fija.
 */
export const PRODUCTION_ID = 'shuriken-optical-glass-production-01';

export const PRODUCTION_01 = Object.freeze({
  id: PRODUCTION_ID,
  parent: BASELINE_ID,
  // Lo unico que cambia respecto a baseline-01:
  differences: Object.freeze([
    'REFRACTION_ROLLOFF activado (nuevo): rodilla knee 1.5 / max 2.8 sobre la ' +
    'copia del environment usada por la refraccion. El PMREM de reflexion no cambia.',
    'BLOOM.strength 0.22 -> 0.18: el bloom no causaba el clip duro (4.79 -> 4.63 % ' +
    'al apagarlo) pero si lo esparcia: a p=0.5 el glow cubria ~4x el area real del ' +
    'objeto y velaba el negro. Se recorta, no se elimina: aporta al look.',
  ]),
});

/**
 * Rodilla suave para la copia de REFRACCION del environment.
 *   v <= knee            -> pasa intacto (las bandas del banco trasero, 1.15-1.55)
 *   v >  knee            -> comprime asintoticamente hacia max
 * Barrido medido: knee 1.8/3.6 deja 3.56 % de clip, 1.6/3.0 ya limpia (0.00 %).
 * Se elige 1.5/2.8, un escalon por debajo del limite, para tener margen si
 * cambia el viewport o el aspect. Coste sobre la vista DEBUG aprobada: nulo
 * (mean luma 37.1 -> 36.6).
 */
export const REFRACTION_ROLLOFF = Object.freeze({
  enabled: true,
  knee: 1.5,
  max: 2.8,
});

// ---------------------------------------------------------------------------
// 1. GLB SOURCE VALUES  (documentacion / verificacion — NO se aplican)
// ---------------------------------------------------------------------------
// Copia literal de lo inspeccionado en out/shuriken.glb. El runtime lee estos
// valores del propio archivo; esta tabla existe para poder assertar que el GLB
// no ha cambiado bajo nuestros pies.
export const GLB_SOURCE = Object.freeze({
  generator: 'Khronos glTF Blender I/O v5.2.39',
  extensionsUsed: Object.freeze([
    'KHR_materials_transmission',
    'KHR_materials_volume',
    'KHR_materials_dispersion',
    'KHR_materials_ior',
  ]),
  material: Object.freeze({
    name: 'MAT_GLASS_Shuriken',
    baseColorFactor: null,        // ausente en el GLB -> default [1,1,1,1]
    metalness: 0,
    roughness: 0,
    transmission: 1.0,
    ior: 1.62,
    thickness: 0.252,
    dispersion: 0.75,
    attenuationColor: 0xfafcff,   // [0.955, 0.975, 1.0]
    attenuationDistance: 8.0,
    doubleSided: false,
    iridescence: 0,               // KHR_materials_iridescence NO existe
    textures: 0,
  }),
  nodes: Object.freeze(['MODEL_Shuriken', 'RIG_Tilt', 'RIG_Spin',
                        'Shuriken_Blade_01', 'Shuriken_Blade_02',
                        'Shuriken_Blade_03', 'Shuriken_Blade_04',
                        'RIG_CamTarget', 'CAM_Front', 'CAM_Hero']),
  cameras: Object.freeze(['CAM_Front', 'CAM_Hero']),
  animations: Object.freeze({ MASTER_SCROLL: 1.0, CINEMATIC_HERO: 8.0 }),
  bbox: Object.freeze([1.980, 1.980, 0.256]),
  triangles: 10126,
  vertices: 5821,
  meshDatablocks: 1,
  meshInstances: 4,
});

// ---------------------------------------------------------------------------
// 2. RUNTIME OVERRIDES — preset OPTICAL_IRIDESCENT_GLASS
// ---------------------------------------------------------------------------
export const OPTICAL_IRIDESCENT_GLASS = Object.freeze({
  name: 'OPTICAL_IRIDESCENT_GLASS',

  /**
   * Campos que se toman del GLB si existen. Si el material de origen no los
   * trae, se usa el fallback. Nunca se sobreescriben en silencio: el valor
   * original queda en material.userData.glbSource.
   */
  preserveFromSource: Object.freeze({
    transmission:        1.0,
    ior:                 1.62,
    dispersion:          0.75,
    attenuationColor:    0xfafcff,
    attenuationDistance: 8.0,
  }),

  /**
   * Overrides explicitos. Cada uno con su motivo, porque dos de ellos NO son
   * fieles al GLB y hay que poder justificarlos.
   */
  overrides: Object.freeze({
    color:       0xffffff,   // el GLB no trae baseColorFactor; se fija explicito
    metalness:   0.0,
    roughness:   0.03,       // GLB 0.0 -> 0.03 da highlights con forma, no puntuales

    // GLB 0.252 (grosor real de la hoja). En three el thickness controla ademas
    // cuanto se desplaza el rayo refractado; a 0.252 la refraccion no dobla y
    // no hay lectura de volumen ni recorrido donde separarse la dispersion.
    thickness:   0.85,

    // El GLB no puede llevar thin-film: KHR_materials_iridescence no existe ahi.
    iridescence:                0.30,
    iridescenceIOR:             1.30,
    iridescenceThicknessRange:  Object.freeze([120, 440]),

    specularIntensity: 1.0,
    specularColor:     0xffffff,
    envMapIntensity:   1.3,

    // three implementa KHR_materials_dispersion con
    //   halfSpread = ( ior - 1.0 ) * 0.025 * dispersion
    // que con ior 1.62 y dispersion 0.75 da ~0.012: invisible a esta escala.
    // El gain multiplica esa misma linea; sigue siendo separacion optica real
    // de tres rayos con IOR distinto por canal, no un outline pintado.
    dispersionGain: 12.0,
  }),

  dispersionGainRange: Object.freeze({ min: 0, max: 30, recommended: [9, 12] }),

  // El GLB declara doubleSided:false -> FrontSide. transmission no es alpha blend.
  side:        'FrontSide',
  transparent: false,
  depthWrite:  true,
});

// ---------------------------------------------------------------------------
// 3. OPTICAL ENVIRONMENT — lo que el cristal REFLEJA y REFRACTA
// ---------------------------------------------------------------------------
/**
 * Regla que gobierna el diseno: la dispersion solo se ve en transiciones
 * brillante -> oscuro. Un environment de blanco grande y suave llena todo el
 * cristal de blanco (milky glass) y mata el efecto. De ahi: negro controlado,
 * pocas cards duras y alargadas, y un banco trasero rayado.
 *
 * Emisores elipticos en esfericas:
 *   su = ancho angular en azimut, sv = alto angular en elevacion
 *   su << sv -> strip vertical -> streak especular largo sobre el filo
 *   soft 0..1 -> 0 borde duro (buena dispersion), 1 falloff amplio
 */
export const OPTICAL_STUDIO = Object.freeze({
  name: 'OPTICAL_STUDIO_01',
  resolution: 2048,              // ancho del equirect; alto = width/2
  contrast: 1.0,
  chroma: 1.0,

  // floorLum = lerp(floor.hi, floor.lo, clamp(contrast,0,2)/2)
  // Negro controlado, nunca absoluto: con ambiente 0 la refraccion se muere y
  // el cristal lee como cromo oscuro.
  floor: Object.freeze({ hi: 0.014, lo: 0.002 }),
  floorTint: Object.freeze([0.30, 0.32, 0.40]),   // termino constante por canal
  floorRamp: Object.freeze([1.90, 1.95, 2.15]),   // termino * t (t = up-ness)

  emitters: Object.freeze([
    // Dome: gran area blanca, muy baja. Evita que el negro sea absoluto.
    Object.freeze({ role: 'dome',        dir: [ 0.05, 1.00,  0.05], su: 1.30,  sv: 0.80,  soft: 1.00, color: [0.97, 0.98, 1.00], intensity: 0.34 }),
    // Key strip vertical frente-izquierda: el streak principal.
    Object.freeze({ role: 'key',         dir: [-0.62, 0.45,  0.64], su: 0.11,  sv: 0.85,  soft: 0.30, color: [1.00, 1.00, 1.00], intensity: 7.00 }),
    // Rim strip trasero-derecha, duro y estrecho: separa el borde del fondo.
    Object.freeze({ role: 'rim',         dir: [ 0.72, 0.18, -0.67], su: 0.075, sv: 0.62,  soft: 0.22, color: [1.00, 1.00, 1.00], intensity: 13.00 }),
    // Barra horizontal superior: caballete de luz sobre las aristas altas.
    Object.freeze({ role: 'topBar',      dir: [-0.10, 0.82, -0.15], su: 1.05,  sv: 0.075, soft: 0.35, color: [1.00, 1.00, 1.00], intensity: 5.00 }),
    // Fill frontal amplio y bajisimo: interior legible, nunca lechoso.
    Object.freeze({ role: 'frontFill',   dir: [ 0.05, 0.02,  1.00], su: 0.95,  sv: 0.70,  soft: 1.00, color: [0.94, 0.96, 1.00], intensity: 0.20 }),
    // Cierra el banco trasero por arriba.
    Object.freeze({ role: 'rearTopBar',  dir: [ 0.02, 0.62, -0.78], su: 0.60,  sv: 0.16,  soft: 0.55, color: [1.00, 1.00, 1.00], intensity: 0.90 }),
    // Kicker inferior estrecho: caustica en las puntas.
    Object.freeze({ role: 'kicker',      dir: [ 0.25, -0.70, 0.55], su: 0.70,  sv: 0.09,  soft: 0.45, color: [1.00, 0.99, 0.97], intensity: 2.20 }),
    // Card lateral derecha: segunda lectura de volumen.
    Object.freeze({ role: 'sideCard',    dir: [ 0.98, 0.05,  0.15], su: 0.09,  sv: 0.50,  soft: 0.30, color: [1.00, 1.00, 1.00], intensity: 4.00 }),
  ]),

  // Acentos cromaticos: frio a un lado, calido al otro, violeta muy bajo abajo.
  // Refuerzan la separacion espectral sin pintar un arcoiris.
  chromaEmitters: Object.freeze([
    Object.freeze({ role: 'coolLeft',    dir: [-0.95, 0.08, -0.28], su: 0.60, sv: 0.75, soft: 0.90, color: [0.38, 0.62, 1.00], intensity: 1.45 }),
    Object.freeze({ role: 'warmRight',   dir: [ 0.55, -0.42, -0.72], su: 0.50, sv: 0.55, soft: 0.85, color: [1.00, 0.58, 0.26], intensity: 1.20 }),
    Object.freeze({ role: 'violetLower', dir: [-0.30, -0.88, -0.30], su: 0.55, sv: 0.45, soft: 0.95, color: [0.68, 0.45, 1.00], intensity: 0.40 }),
  ]),

  /**
   * Banco trasero rayado. La camara mira hacia -Z, asi que la pared de atras es
   * lo que se ve DENTRO del cristal. Cada transicion banda->hueco es un borde
   * donde la dispersion separa R/G/B; es lo que da bordes refractivos y volumen.
   */
  rearStripeBank: Object.freeze({
    count: 13,
    phiFrom: -0.95,   // x PI
    phiTo:   -0.05,   // x PI
    su: 0.052, sv: 1.05, soft: 0.40,
    tiltOdd: 0.07, tiltEven: -0.05,
    // Alternancia clara/oscura con irregularidad: bandas perfectamente
    // regulares leen como patron, no como studio.
    brightBase: 1.15, brightAmp: 0.40, brightFreq: 1.7,
    darkBase:   0.26, darkAmp:   0.10, darkFreq:   2.3,
  }),

  // Perfil de caida del emisor: edge = 1 - u^lerp(hard,softP,soft)
  //                             w    = max(edge,0)^lerp(gHard,gSoft,soft)
  falloff: Object.freeze({ hard: 14.0, softP: 1.6, gHard: 0.5, gSoft: 2.0 }),
});

// ---------------------------------------------------------------------------
// 4. VISIBLE BACKGROUND — lo que el usuario VE (distinto del environment)
// ---------------------------------------------------------------------------
export const VISIBLE_BACKGROUND = Object.freeze({
  default: 'graphite',
  styles: Object.freeze({
    graphite: Object.freeze(['#171a20', '#06070a']),
    ink:      Object.freeze(['#000000', '#000000']),
    slate:    Object.freeze(['#333b46', '#0d1014']),
    paper:    Object.freeze(['#fbfcfe', '#dde3ec']),
  }),
  sphere: Object.freeze({ radius: 80, widthSegments: 48, heightSegments: 24, renderOrder: -1000 }),
});

// ---------------------------------------------------------------------------
// 5-7. RENDERER / TONE MAPPING / EXPOSURE / BLOOM
// ---------------------------------------------------------------------------
export const RENDERER = Object.freeze({
  antialias: true,
  alpha: false,
  // V0.2.0: pasa a false. Solo lo necesitaba el harness de captura externo
  // (toDataURL sobre el canvas), que no existe en el runtime de Framer. Con
  // render por demanda el frame presentado lo conserva el compositor, asi que
  // la imagen sigue en pantalla entre renders. renderOnce() sigue funcionando:
  // dibuja, lo que no queda garantizado es el readback posterior al present.
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
  outputColorSpace: 'SRGBColorSpace',
  toneMapping: 'ACESFilmicToneMapping',
  toneMappingExposure: 1.08,
});

export const BLOOM = Object.freeze({
  enabled: true,
  strength: 0.18,   // production-01; baseline-01 era 0.22
  radius: 0.55,
  threshold: 1.0,
});

// ---------------------------------------------------------------------------
// 8. CAMERAS
// ---------------------------------------------------------------------------
export const CAMERAS = Object.freeze({
  // PRODUCTION: authored en Blender, viven dentro del GLB y las anima el clip.
  production: Object.freeze(['CAM_Hero', 'CAM_Front']),
  productionDefault: 'CAM_Hero',
  // El clip MASTER_SCROLL anima CAM_Hero (translation + rotation).
  scrubCamera: 'CAM_Hero',

  // DEBUG: camara de inspeccion, NO forma parte de la cinematografia.
  debug: Object.freeze({
    fov: 30, near: 0.05, far: 400,
    position: Object.freeze([2.05, 1.45, 4.30]),
    target: Object.freeze([0, 0, 0]),
  }),
});

// ---------------------------------------------------------------------------
// 9. QUALITY TIERS  (provisionales — ver PERFORMANCE)
// ---------------------------------------------------------------------------
export const QUALITY = Object.freeze({
  HIGH: Object.freeze({
    // V0.2.5: tope de DPR. En retina, 2.0 cuadruplica los pixeles del pase de
    // transmision y del bloom sin que se note en un objeto de cristal. 1.5
    // mantiene el borde limpio a un coste muy inferior.
    maxPixelRatio: 1.5,
    transmissionResolutionScale: 1.0,
    environmentResolution: 2048,
    bloom: true,
    antialias: true,
  }),
  MEDIUM: Object.freeze({
    maxPixelRatio: 1.25,
    transmissionResolutionScale: 0.75,
    environmentResolution: 1024,
    bloom: true,
    antialias: true,
  }),
  LOW: Object.freeze({
    maxPixelRatio: 1.0,
    transmissionResolutionScale: 0.5,
    environmentResolution: 512,
    bloom: false,
    antialias: true,
  }),
});

export const DEFAULT_QUALITY = 'HIGH';

// ---------------------------------------------------------------------------
// 9b. AUTO QUALITY  (V0.2.5)
// ---------------------------------------------------------------------------
/**
 * Seleccion determinista de tier a partir de CAPACIDADES del navegador.
 *
 * Deliberadamente NO hay benchmark de GPU ni clasificacion por userAgent: no
 * son fiables. Se usan solo senales declaradas y baratas, y la regla es
 * conservadora: ante la duda, un tier mas bajo. Estabilidad antes que presumir.
 *
 * Senales usadas (todas se exponen en stats.autoSignals):
 *   width / height   tamano REAL del componente, no el de la pantalla
 *   dpr              devicePixelRatio
 *   coarsePointer    (pointer: coarse) -> dedo
 *   noHover          (hover: none)
 *   cores            navigator.hardwareConcurrency (0 si no existe)
 *   memoryGb         navigator.deviceMemory (0 si no existe)
 *   webgl2           el renderer arranco con contexto WebGL2
 *
 * Reglas, en orden:
 *   1. sin webgl2                        -> LOW   (contexto WebGL1: conservador)
 *   2. puntero grueso y ancho < 768      -> LOW   (movil)
 *   3. puntero grueso                    -> MEDIUM(tablet, aunque sea retina)
 *   4. dpr >= 2 y ancho >= 1600          -> MEDIUM(retina grande: framebuffer enorme)
 *   5. cores <= 4                        -> MEDIUM
 *   6. memoria <= 4 GB                   -> MEDIUM
 *   7. resto                             -> HIGH
 */
export const AUTO_QUALITY = Object.freeze({
  mobileMaxWidth: 768,
  largeRetinaMinWidth: 1600,
  largeRetinaMinDpr: 2,
  lowCores: 4,
  lowMemoryGb: 4,
});

// ---------------------------------------------------------------------------
// 10a. RESPONSIVE  (V0.2.4)
// ---------------------------------------------------------------------------
/**
 * Encuadre responsive. NO sustituye a la camara authored: se aplica como offset
 * en un rig padre.
 *
 *   distanceMultiplier  multiplica la distancia de la camara al origen. 1 = tal
 *                       cual la animo Blender. >1 aleja (cabe mas), <1 acerca.
 *   cameraX / cameraY   desplazamiento lateral tipo lens shift, en unidades de
 *                       mundo. No reorienta la camara.
 *   fovOffset           grados sumados al fov authored. 0 = intacto.
 *   pointerScale        multiplica la fuerza de pointer del panel.
 *   grabScale           idem para grab.
 *
 * Los numeros de distancia salen de MEDIR la cobertura NDC real del shuriken en
 * cada viewport, no de estimarlos. Ver el informe de calibracion.
 */
export const RESPONSIVE = Object.freeze({
  breakpoints: Object.freeze({ desktop: 1024, tablet: 768 }),

  profiles: Object.freeze({
    desktop: Object.freeze({
      name: 'desktop',
      cameraX: 0, cameraY: 0,
      distanceMultiplier: 1.0,
      fovOffset: 0,
      pointerScale: 1.0,
      grabScale: 1.0,
    }),
    tablet: Object.freeze({
      name: 'tablet',
      cameraX: 0, cameraY: 0,
      // 1.08 iguala el peor desbordamiento del tablet (1.70) con el del
      // desktop aprobado (1.57). Medido, no estimado.
      distanceMultiplier: 1.08,
      fovOffset: 0,
      pointerScale: 0.8,
      grabScale: 0.9,
    }),
    mobile: Object.freeze({
      name: 'mobile',
      cameraX: 0, cameraY: 0,
      // 1.12 iguala el peor desbordamiento del movil (1.75) con el del
      // desktop aprobado (1.57).
      distanceMultiplier: 1.12,
      fovOffset: 0,
      pointerScale: 0,      // sin hover en movil
      grabScale: 0.85,
    }),
  }),

  /**
   * Correccion continua por aspect ratio, ENCIMA del perfil.
   *
   * El fov es VERTICAL: al estrecharse el viewport, el ancho visible cae en
   * proporcion directa al aspect y las cuchillas se salen por los lados. Para
   * mantener la cobertura horizontal hay que alejarse en proporcion 1/aspect.
   * Se acota para que en portrait extremo el modelo no acabe diminuto.
   */
  aspectCorrection: Object.freeze({
    // CALIBRADO, no estimado. Se midio la caja del shuriken proyectada a NDC en
    // 7 viewports x 3 poses de scroll. El recorte es SIEMPRE horizontal y el
    // multiplicador necesario resulto ser 1.011/aspect con un ratio constante
    // de 1.011 en los 7 casos: la correccion exacta es 1/aspect.
    reference: 1.01,
    min: 1.0,           // nunca acercar por aspecto: solo alejar
    // Tope: en portrait de movil (aspect 0.46) hace falta 2.19. Por encima de
    // ~2.3 el shuriken empezaria a quedarse pequeno sin ganar nada.
    max: 2.3,
  }),
});

// ---------------------------------------------------------------------------
// 10b. INTERACTION  (V0.2.2)
// ---------------------------------------------------------------------------
/**
 * Offsets de interaccion. NO tocan el look ni la animacion authored: se aplican
 * en un grupo propio por ENCIMA de MODEL_Shuriken, asi que se COMPONEN con
 * MASTER_SCROLL en vez de sobrescribirlo.
 *
 * El suavizado es exponencial (1 - e^(-dt/tau)), no un muelle: es independiente
 * del frame rate y NUNCA sobrepasa el objetivo. Nada de rebote.
 */
export const INTERACTION = Object.freeze({
  pointer: Object.freeze({
    yawDegrees: 8,        // +-8 grados de guinada
    pitchDegrees: 5,      // +-5 grados de cabeceo
    tauSeconds: 0.12,     // reaccion viva pero no nerviosa
    deadZone: 0.03,       // ignora el micro-temblor del cursor en el centro
  }),
  grab: Object.freeze({
    yawDegrees: 35,
    pitchDegrees: 20,
    returnTauSeconds: 0.35,   // retorno premium, sin muelle
  }),
  // Por debajo de esto se considera convergido: se fija el valor y se dejan de
  // pedir frames. Es lo que permite volver a DEMAND.
  epsilon: 0.0005,
});

// ---------------------------------------------------------------------------
// 10. ANIMATION
// ---------------------------------------------------------------------------
export const ANIMATION = Object.freeze({
  // Clip scrubbeado externamente via setProgress(0..1). No se reproduce solo.
  scrubClip: 'MASTER_SCROLL',
  // Clip de reproduccion temporal normal.
  cinematicClip: 'CINEMATIC_HERO',
  expectedDurations: Object.freeze({ MASTER_SCROLL: 1.0, CINEMATIC_HERO: 8.0 }),
  durationToleranceSeconds: 0.001,
});
