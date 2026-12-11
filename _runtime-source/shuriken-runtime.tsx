import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  BASELINE_ID, PRODUCTION_ID, PRODUCTION_01, GLB_SOURCE, OPTICAL_IRIDESCENT_GLASS,
  RENDERER, BLOOM, CAMERAS, QUALITY, DEFAULT_QUALITY, ANIMATION, INTERACTION,
  RESPONSIVE, AUTO_QUALITY,
} from "./baseline";
import { GlassRuntime, collectGlassMaterials } from "./glass-runtime";
import { EnvironmentRuntime } from "./environment-runtime";
import { AnimationRuntime, MODE } from "./animation-runtime";
import { dispersionPatchStatus } from "./dispersion-patch";
import { createShurikenMotion } from "./shuriken-motion";

/**
 * SHURIKEN EXPERIENCE
 * ===================
 *
 * Orquestador. Junta las piezas y expone una API externa pequena. No contiene
 * numeros de look: todos vienen de baseline.js.
 *
 * Reparto de responsabilidades:
 *   baseline.js            valores congelados (unico sitio con numeros de look)
 *   dispersion-patch.js    parche encapsulado del shader de transmision
 *   glass-runtime.js       preset OPTICAL_IRIDESCENT_GLASS sobre materiales GLB
 *   environment-runtime.js environment optico + fondo visible + backdrop dual
 *   animation-runtime.js   AnimationMixer: scrub y playback de clips del GLB
 *   shuriken-experience.js carga del GLB, camaras, render loop, API publica
 *
 * CAMARAS
 *   PRODUCTION  CAM_Hero / CAM_Front. Authored en Blender, viven en el GLB, las
 *               anima el clip. MASTER_SCROLL anima CAM_Hero.
 *   DEBUG       camara orbital de inspeccion. No forma parte de la
 *               cinematografia y nunca se usa por defecto en modo scrub.
 */

const DEBUG_CAMERA = 'DEBUG';

/**
 * ESTADOS DE PLAYBACK — autoridad unica.
 *
 * Solo uno esta activo a la vez y AnimationRuntime._takeAction() hace
 * stopAllAction() antes de cada cambio, asi que es imposible que dos clips
 * conduzcan los mismos tracks a la vez.
 *
 * Prioridad efectiva (la impone quien llama, no un arbitro escondido):
 *   play() explicito / CINEMATIC  >  SCROLL  >  INTRO  >  LOOP  >  IDLE
 * SCROLL gana siempre que llega un setProgress: el scroll del usuario manda.
 */
const PLAYBACK_STATE = Object.freeze({
  IDLE: 'IDLE',
  INTRO: 'INTRO',
  LOOP: 'LOOP',
  SCROLL: 'SCROLL',
  CINEMATIC: 'CINEMATIC',
  PAUSED: 'PAUSED',
  STATIC: 'STATIC',
});

export class ShurikenExperience {
  declare container: HTMLElement
  declare glbUrl: string
  declare baselineId: string
  declare parentBaselineId: string
  declare gltf: any
  declare _width: number
  declare _height: number
  declare _quality: any
  declare _pointer: THREE.Vector2
  declare _running: boolean
  declare _disposed: boolean
  declare _frameTimes: number[]
  declare _renderSnapshot: { calls: number; triangles: number }
  declare renderer: THREE.WebGLRenderer
  declare scene: THREE.Scene
  declare composer: any
  declare renderPass: any
  declare bloomPass: any
  declare environment: EnvironmentRuntime
  declare debugCamera: THREE.PerspectiveCamera
  declare controls: any
  declare productionCameras: Map<string, any>
  declare activeCameraName: any
  declare glass: GlassRuntime
  declare animation: any
  declare motion: any
  declare _motionDriving: boolean
  declare model: any
  declare _clock: THREE.Clock
  declare _renderMode: 'demand' | 'continuous'
  declare _needsRender: boolean
  declare _frameHandle: number | null
  declare _documentVisible: boolean
  declare _renderCount: number
  declare _invalidateCount: number
  declare _demandFrame: () => void
  declare _continuousLoop: () => void
  declare _onVisibilityChange: () => void
  declare _onClipFinished: () => void
  declare _interaction: any
  declare _interactionRoot: any
  declare _interactionTime: number
  declare _playbackState: string
  declare _sequence: { intro: string | null; loop: string | null }
  declare _stateBeforePause: string
  declare _reducedMotion: boolean
  declare _continuousArmed: boolean
  declare _cameraRig: any
  declare _responsiveMode: string
  declare _activeProfile: any
  declare _requestedQuality: string
  declare _contextLost: boolean
  declare _contextRestoreAttempts: number
  declare _onContextLost: any
  declare _onContextLostEvent: any
  declare _onContextRestoredEvent: any

  static async create(options: any) {
    const experience = new ShurikenExperience(options);
    await experience._load();
    return experience;
  }

  /** true si el navegador puede crear un contexto WebGL en absoluto. */
  static isWebGLAvailable() {
    try {
      const canvas = document.createElement('canvas');
      return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch (error) {
      return false;
    }
  }

  constructor({
    container,
    glbUrl = '/assets/shuriken.glb',
    quality = DEFAULT_QUALITY,
    onContextLost = null,
    width = container.clientWidth || window.innerWidth,
    height = container.clientHeight || window.innerHeight,
  }: any) {
    this.container = container;
    this.glbUrl = glbUrl;
    this._requestedQuality = quality;
    this._onContextLost = onContextLost;
    this._contextLost = false;
    this._contextRestoreAttempts = 0;
    this.baselineId = PRODUCTION_ID;
    this.parentBaselineId = BASELINE_ID;

    this._width = width;
    this._height = height;
    this._quality = quality;
    this._pointer = new THREE.Vector2(0, 0);
    this._running = false;
    this._disposed = false;
    this._frameTimes = [] as number[];
    // Snapshot al final del frame: leer renderer.info desde un setInterval cae
    // a mitad del frame y devuelve cuentas parciales.
    this._renderSnapshot = { calls: 0, triangles: 0 };

    // ---------------------------------------------------------- renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: RENDERER.antialias,
      alpha: RENDERER.alpha,
      preserveDrawingBuffer: RENDERER.preserveDrawingBuffer,
      powerPreference: RENDERER.powerPreference,
    });
    this.renderer.outputColorSpace = (THREE as any)[RENDERER.outputColorSpace];
    this.renderer.toneMapping = (THREE as any)[RENDERER.toneMapping];
    this.renderer.toneMappingExposure = RENDERER.toneMappingExposure;
    this.renderer.setSize(width, height);
    // Reset manual: three lo hace en cada renderer.render(), y con EffectComposer
    // eso deja info.render con los datos del ultimo quad de post, no del frame.
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    // ------------------------------------------------ perdida de contexto
    // Un solo intento de restauracion. Sin bucles de reintento: si no vuelve,
    // se avisa al adapter para que muestre el fallback y se para todo.
    this._onContextLostEvent = (event: any) => {
      event.preventDefault();          // permite que el navegador lo restaure
      this._contextLost = true;
      this._suspendFrames();
      if (this._contextRestoreAttempts >= 1 && this._onContextLost) {
        this._onContextLost('WEBGL_CONTEXT_LOST');
      }
    };
    this._onContextRestoredEvent = () => {
      this._contextRestoreAttempts++;
      if (this._contextRestoreAttempts > 1) {
        // Ya se intento una vez y ha vuelto a caer: no se insiste.
        if (this._onContextLost) this._onContextLost('WEBGL_CONTEXT_LOST');
        return;
      }
      this._contextLost = false;
      if (this._running) this._syncRenderMode();
      this.invalidate();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this._onContextLostEvent);
    this.renderer.domElement.addEventListener('webglcontextrestored', this._onContextRestoredEvent);

    this.scene = new THREE.Scene();

    // ------------------------------------------------------------- post
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, null as any);
    this.composer.addPass(this.renderPass);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height), BLOOM.strength, BLOOM.radius, BLOOM.threshold
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // ------------------------------------------------------ environment
    // El predicado de pase lo aporta la experiencia porque es quien conoce el
    // composer: cualquier render target que no sea suyo es el de transmision.
    this.environment = new EnvironmentRuntime(this.renderer, (rt: any) =>
      rt === null || rt === this.composer.renderTarget1 || rt === this.composer.renderTarget2
    );

    // ----------------------------------------------------- debug camera
    const d = CAMERAS.debug;
    this.debugCamera = new THREE.PerspectiveCamera(d.fov, width / height, d.near, d.far);
    this.debugCamera.name = DEBUG_CAMERA;
    this.debugCamera.position.fromArray(d.position as unknown as number[]);
    this.debugCamera.lookAt(...(d.target as unknown as [number, number, number]));

    this.controls = new OrbitControls(this.debugCamera, this.renderer.domElement);
    this.controls.target.set(...(d.target as unknown as [number, number, number]));
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 18;
    this.controls.enabled = false;          // solo activo con la camara DEBUG
    this.controls.update();

    this.productionCameras = new Map<string, any>();
    this.activeCameraName = null as any;

    this.glass = new GlassRuntime(OPTICAL_IRIDESCENT_GLASS);
    this.animation = null as any;
    this.motion = null as any;
    this._motionDriving = false;
    this.model = null as any;

    this._clock = new THREE.Clock();

    // ------------------------------------------------ planificacion V0.2.0
    // DEMAND     no hay bucle. Solo se dibuja cuando algo invalida la escena.
    // CONTINUOUS bucle por frame. Solo mientras algo avanza solo en el tiempo
    //            (CINEMATIC_HERO, y en el futuro loops o transiciones).
    this._renderMode = 'demand';
    this._needsRender = false;
    this._frameHandle = null;
    this._continuousArmed = false;
    this._documentVisible =
      typeof document === 'undefined' || document.visibilityState !== 'hidden';
    this._renderCount = 0;
    this._invalidateCount = 0;

    this._continuousLoop = this._continuousLoop.bind(this);
    this._demandFrame = this._demandFrame.bind(this);

    // Pestana oculta: no se dibuja. Al volver se restaura segun el modo, sin
    // tocar el progreso de MASTER_SCROLL.
    this._onVisibilityChange = () => {
      this._documentVisible = document.visibilityState !== 'hidden';
      if (!this._documentVisible) {
        this._suspendFrames();
      } else if (this._running) {
        if (this._renderMode === 'continuous') this._enterContinuous();
        else this.invalidate();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }

    // Cuando el clip de playback termina ya no hay nada que avance solo:
    // se vuelve a demanda sin que el usuario tenga que pedirlo.
    // ----------------------------------------------- responsive V0.2.4
    this._cameraRig = null;
    this._responsiveMode = 'auto';
    this._activeProfile = RESPONSIVE.profiles.desktop;

    // ------------------------------------------------ playback V0.2.3
    this._playbackState = PLAYBACK_STATE.IDLE;
    this._sequence = { intro: null, loop: null };
    this._stateBeforePause = PLAYBACK_STATE.IDLE;
    // Bandera preparada para el fallback de accesibilidad. V0.2.3 NO cambia
    // ningun comportamiento con ella todavia: solo se expone en stats.
    this._reducedMotion =
      typeof window !== 'undefined' && !!window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // -------------------------------------------------- interaccion V0.2.2
    this._interactionRoot = null;
    this._interactionTime = performance.now();
    this._interaction = {
      pointerTarget: new THREE.Vector2(0, 0),
      pointerCurrent: new THREE.Vector2(0, 0),
      grabTarget: new THREE.Vector2(0, 0),
      grabCurrent: new THREE.Vector2(0, 0),
      dragging: false,
      pointerEnabled: true,
      grabEnabled: true,
      pointerStrength: 1,
      grabStrength: 1,
      returnOnRelease: true,
      converged: true,
    };

    this._onClipFinished = () => {
      if (!this.animation || this.animation.mode !== MODE.PLAYBACK) return;

      // INTRO termina -> encadena LOOP si existe de verdad.
      if (this._playbackState === PLAYBACK_STATE.INTRO) {
        const loop = this._sequence.loop;
        if (loop && this.animation.clips.has(loop)) {
          this.animation.play(loop, { loop: true });
          this._setPlaybackState(PLAYBACK_STATE.LOOP);
          return;
        }
      }
      // Sin loop encadenado: se queda en la pose final (clampWhenFinished) y
      // vuelve a reposo. Nunca se reinicia la intro sola.
      this._setPlaybackState(PLAYBACK_STATE.IDLE);
    };
  }

  // ====================================================== carga del GLB
  async _load() {
    const gltf: any = await new GLTFLoader().loadAsync(this.glbUrl);
    this.gltf = gltf;
    this.scene.add(gltf.scene);
    this.model = gltf.scene.getObjectByName('MODEL_Shuriken') || gltf.scene;

    // Camaras authored: se conservan tal cual, no se sustituyen.
    for (const camera of gltf.cameras) {
      if (camera.name) this.productionCameras.set(camera.name, camera);
    }
    for (const name of CAMERAS.production) {
      if (!this.productionCameras.has(name)) {
        console.warn(`[ShurikenExperience] el GLB no trae la camara "${name}"`);
      }
    }

    for (const object of gltf.scene.children) {
      if (object.isMesh) object.frustumCulled = false;
    }
    gltf.scene.traverse((o: any) => { if (o.isMesh) o.frustumCulled = false; });

    // Seleccion de materiales explicita: MAT_GLASS_*
    const glassMaterials = collectGlassMaterials(gltf.scene, /^MAT_GLASS_/);
    this.glass.enhance(glassMaterials);

    // ------------------------------------------------ RUNTIME_INTERACTION_ROOT
    // Grupo vacio insertado por ENCIMA de MODEL_Shuriken. Ese nodo es la raiz
    // del modelo y NINGUN clip lo anima (MASTER_SCROLL mueve RIG_Tilt, RIG_Spin,
    // las hojas, CAM_Hero y RIG_CamTarget). Rotando este grupo el offset se
    // COMPONE con la pose authored en vez de sobrescribirla, y las camaras se
    // quedan fuera, asi que la cinematografia no se toca.
    //
    // Se crea ANTES del AnimationRuntime para que el mixer resuelva sus
    // bindings ya con la jerarquia definitiva.
    this._interactionRoot = new THREE.Group();
    this._interactionRoot.name = 'RUNTIME_INTERACTION_ROOT';
    const modelRoot = gltf.scene.getObjectByName('MODEL_Shuriken');
    if (modelRoot && modelRoot.parent) {
      modelRoot.parent.add(this._interactionRoot);
      this._interactionRoot.add(modelRoot);
    } else {
      // Fallback: todo lo que no sea camara pasa a colgar del rig.
      const movable = gltf.scene.children.filter((o: any) => !o.isCamera);
      gltf.scene.add(this._interactionRoot);
      for (const object of movable) this._interactionRoot.add(object);
    }

    // ----------------------------------------------- RUNTIME_CAMERA_RIG
    // Grupo vacio por ENCIMA de las camaras authored. MASTER_SCROLL anima la
    // posicion LOCAL de CAM_Hero dentro del rig; el responsive solo mueve el
    // rig. Nunca se escribe sobre la camara, asi que el mixer no tiene con
    // quien pelear. El rig no lleva rotacion ni escala: una escala en la
    // matriz de la camara deformaria la matriz de vista.
    this._cameraRig = new THREE.Group();
    this._cameraRig.name = 'RUNTIME_CAMERA_RIG';
    gltf.scene.add(this._cameraRig);
    for (const camera of this.productionCameras.values()) {
      // fov authored guardado: el offset responsive siempre se calcula desde
      // el original, nunca acumulando sobre el valor ya modificado.
      camera.userData.authoredFov = camera.fov;
      this._cameraRig.add(camera);
    }

    // Animaciones reales del GLB. Nada reconstruido a mano.
    this.animation = new AnimationRuntime(gltf.scene, gltf.animations);
    this.animation.mixer.addEventListener('finished', this._onClipFinished);

    // V0.2.6 — motion hero (intro matte->glass, loop spin, acentos). Comparte
    // el MISMO mixer que AnimationRuntime: no hay segundo mixer ni segundo RAF.
    // Solo existe si el GLB trae de verdad los tres clips; con el GLB preview
    // queda null y el comportamiento anterior se mantiene intacto.
    const MOTION_CLIPS = ['INTRO_Appear', 'LOOP_Spin', 'ACCENT_Pulse'];
    if (MOTION_CLIPS.every((n) => this.animation.clips.has(n))) {
      this.motion = createShurikenMotion({
        THREE,
        mixer: this.animation.mixer,
        animations: gltf.animations,
        root: gltf.scene,
        materialName: 'MAT_GLASS_Shuriken',
        reducedMotion: false,     // el host decide via playMotion(); no se auto-bloquea
        ownsMixerUpdate: true,    // mientras conduce, el motion avanza el mixer
      });
    }

    this.animation.enterScrub(ANIMATION.scrubClip);

    this.setQuality(this._quality);
    this.useCamera(CAMERAS.scrubCamera);
    this.resize(this._width, this._height);
    this.start();
    this.invalidate();          // primer frame: la pose inicial
    return this;
  }

  // ============================================================ API publica

  /**
   * Scrub externo de MASTER_SCROLL. value 0..1 -> tiempo de clip 0..duration.
   * Sampleo absoluto: correcto en cualquier orden, tambien hacia atras.
   * No aplica smoothing: es progreso directo, a proposito.
   */
  setProgress(value: number) {
    this._yieldMotion('scroll');
    if (this.animation.mode !== MODE.SCRUB) this.animation.enterScrub(ANIMATION.scrubClip);
    this.animation.setProgress(value);
    // El scroll del usuario toma el control de inmediato. enterScrub() ya hizo
    // stopAllAction(), asi que intro/loop se cortan en seco: no queda ninguna
    // action acumulando tiempo por detras.
    if (this._playbackState !== PLAYBACK_STATE.SCROLL) {
      this._setPlaybackState(PLAYBACK_STATE.SCROLL);
    }
    // Muestreo absoluto: el mixer ya esta evaluado. Solo falta dibujar, y como
    // mucho una vez por frame del navegador aunque lleguen 20 scroll events.
    this.invalidate();
    return this;
  }

  /** Reproduccion temporal normal (CINEMATIC_HERO). Modo distinto del scrub. */
  /** Reproduccion explicita. Maxima prioridad: pisa intro, loop y scroll. */
  play(name: string = ANIMATION.cinematicClip, options: any = {}) {
    this._yieldMotion('scroll');
    this.animation.play(name, options);
    this._setPlaybackState(PLAYBACK_STATE.CINEMATIC);
    return this;
  }

  /**
   * Secuencia INTRO -> LOOP.
   *
   *   playSequence({ intro: 'INTRO_Hero', loop: 'LOOP_Idle' })
   *
   * Reglas, sin inventar nada: solo se usa un clip si EXISTE en el GLB.
   *   - hay intro          -> se reproduce una vez; al terminar encadena loop
   *   - no hay intro       -> arranca directo en loop
   *   - no hay ninguno     -> IDLE, avisando por consola
   */
  playSequence(options: any = {}) {
    const intro = options.intro || null;
    const loop = options.loop || null;
    this._sequence.intro = intro;
    this._sequence.loop = loop;

    const has = (name: string | null) =>
      !!name && !!this.animation && this.animation.clips.has(name);

    if (has(intro)) {
      this.animation.play(intro as string, { loop: false });
      this._setPlaybackState(PLAYBACK_STATE.INTRO);
    } else if (has(loop)) {
      this.animation.play(loop as string, { loop: true });
      this._setPlaybackState(PLAYBACK_STATE.LOOP);
    } else {
      if (intro || loop) {
        console.warn(
          '[ShurikenExperience] la secuencia pide clips que no estan en el GLB: ' +
          [intro, loop].filter(Boolean).join(', ') +
          '. Clips disponibles: ' + (this.animation ? this.animation.clipNames.join(', ') : '-')
        );
      }
      this._setPlaybackState(PLAYBACK_STATE.IDLE);
    }
    return this;
  }

  /**
   * V0.2.6 — Motion hero: intro (matte->glass) -> loop spin -> acentos.
   * Conduce el MISMO mixer a traves del modulo shuriken-motion. Si el GLB no
   * trae los clips de motion, cae a la secuencia generica intro->loop.
   */
  playMotion() {
    if (!this.motion) {
      return this.playSequence({ intro: 'INTRO_Appear', loop: 'LOOP_Spin' });
    }
    this.animation.stop();          // libera el mixer: solo el motion conduce
    this._motionDriving = true;
    this.motion.setMode(this._reducedMotion ? 'static' : 'intro');
    this._setPlaybackState(PLAYBACK_STATE.INTRO);
    return this;
  }

  /** El motion cede el mixer (scroll/cinematic/static/reset toman el control). */
  _yieldMotion(mode: string = 'scroll') {
    if (this.motion && this._motionDriving) this.motion.setMode(mode);
    this._motionDriving = false;
  }

  /** Corta intro/loop y deja la pose actual. No toca el scrub. */
  stopLoop() {
    if (this._motionDriving) {
      this.motion.setMode('static');
      this._motionDriving = false;
      this._setPlaybackState(PLAYBACK_STATE.IDLE);
      return this;
    }
    if (this._playbackState === PLAYBACK_STATE.LOOP ||
        this._playbackState === PLAYBACK_STATE.INTRO) {
      this.animation.pause();
      this._setPlaybackState(PLAYBACK_STATE.IDLE);
    }
    return this;
  }

  get playbackState() { return this._playbackState; }

  pause() {
    if (this._playbackState !== PLAYBACK_STATE.PAUSED) {
      this._stateBeforePause = this._playbackState;
    }
    if (this._motionDriving) {
      this.motion.setMode('static');
      this._motionDriving = false;
      this._setPlaybackState(PLAYBACK_STATE.PAUSED);
      return this;
    }
    this.animation.pause();
    this._setPlaybackState(PLAYBACK_STATE.PAUSED);
    return this;
  }

  resume() {
    // Si estaba conduciendo el motion, vuelve al loop (no re-lanza la intro).
    if (this.motion && this._stateBeforePause === PLAYBACK_STATE.INTRO) {
      this._motionDriving = true;
      this.motion.setMode(this._reducedMotion ? 'static' : 'loop');
      this._setPlaybackState(PLAYBACK_STATE.INTRO);
      return this;
    }
    this.animation.resume();
    // Vuelve al estado que habia antes de pausar, no a uno generico.
    const back = this.animation.mode === MODE.PLAYBACK
      ? this._stateBeforePause
      : PLAYBACK_STATE.IDLE;
    this._setPlaybackState(
      back === PLAYBACK_STATE.PAUSED ? PLAYBACK_STATE.IDLE : back
    );
    return this;
  }

  /** Vuelve al estado inicial: scrub en 0 y camara de produccion por defecto. */
  reset() {
    this._yieldMotion('static');
    this.animation.enterScrub(ANIMATION.scrubClip);
    this.animation.setProgress(0);
    this.useCamera(CAMERAS.scrubCamera);
    const I = this._interaction;
    I.pointerTarget.set(0, 0); I.pointerCurrent.set(0, 0);
    I.grabTarget.set(0, 0); I.grabCurrent.set(0, 0);
    I.dragging = false; I.converged = true;
    this._applyInteractionPose();
    // Politica explicita de V0.2.3: reset() TAMBIEN neutraliza los offsets de
    // interaccion (arriba) y corta intro/loop/cinematic. La secuencia
    // configurada se conserva: volver a llamar playSequence() no es necesario.
    this._stateBeforePause = PLAYBACK_STATE.IDLE;
    this._setPlaybackState(PLAYBACK_STATE.IDLE);
    return this;
  }

/**
   * Puntero normalizado (-1..1) dentro del area del componente. V0.2.2: ya
   * mueve el RUNTIME_INTERACTION_ROOT, con suavizado propio e independiente del
   * scroll. El scroll sigue siendo directo y exacto.
   */
  setPointer(x: number, y: number) {
    const dead = INTERACTION.pointer.deadZone;
    const cx = THREE.MathUtils.clamp(x, -1, 1);
    const cy = THREE.MathUtils.clamp(y, -1, 1);
    this._pointer.set(cx, cy);
    // Zona muerta: el micro-temblor del cursor en el centro no pide frames.
    this._interaction.pointerTarget.set(
      Math.abs(cx) < dead ? 0 : cx,
      Math.abs(cy) < dead ? 0 : cy
    );
    this._interaction.converged = false;
    this.invalidate();
    return this;
  }
  get pointer() { return this._pointer.clone(); }

  /**
   * Offset de agarre normalizado (-1..1). Mientras `dragging` es true el objeto
   * sigue al dedo/raton 1:1, sin suavizado: el drag debe sentirse directo. Al
   * soltar, si returnOnRelease esta activo, vuelve a neutral con decaimiento
   * exponencial (sin rebote); si no, se queda donde lo dejaste.
   */
  setGrab(x: number, y: number, dragging: boolean = false) {
    const I = this._interaction;
    I.dragging = !!dragging;
    if (dragging) {
      I.grabTarget.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
    } else if (I.returnOnRelease) {
      I.grabTarget.set(0, 0);
    }
    I.converged = false;
    this.invalidate();
    return this;
  }
  get grab() { return this._interaction.grabCurrent.clone(); }

  /**
   * 'auto' | 'desktop' | 'tablet' | 'mobile' | 'off'
   *
   * 'auto' resuelve el perfil con el tamano REAL del componente (no el de la
   * ventana). 'off' deja el encuadre exactamente como lo authored Blender.
   */
  setViewportProfile(mode: string) {
    const valid = ['auto', 'desktop', 'tablet', 'mobile', 'off'];
    if (valid.indexOf(mode) === -1) return this;
    this._responsiveMode = mode;
    this._applyResponsiveFraming(true);
    this.invalidate();
    return this;
  }
  get viewportProfile() { return this._activeProfile ? this._activeProfile.name : 'off'; }
  get responsiveMode() { return this._responsiveMode; }

  /** Perfil que toca segun modo, ancho real y aspect. */
  _resolveProfile() {
    if (this._responsiveMode === 'off') return null;
    if (this._responsiveMode !== 'auto') {
      return (RESPONSIVE.profiles as any)[this._responsiveMode] || RESPONSIVE.profiles.desktop;
    }
    const w = this._width;
    if (w >= RESPONSIVE.breakpoints.desktop) return RESPONSIVE.profiles.desktop;
    if (w >= RESPONSIVE.breakpoints.tablet) return RESPONSIVE.profiles.tablet;
    return RESPONSIVE.profiles.mobile;
  }

  /** Multiplicador de distancia efectivo: perfil + correccion por aspect. */
  _effectiveDistance(profile: any) {
    const aspect = this._height > 0 ? this._width / this._height : 1;
    const c = RESPONSIVE.aspectCorrection;
    const raw = aspect > 0 ? c.reference / aspect : 1;
    const correction = Math.min(c.max, Math.max(c.min, raw));
    return profile.distanceMultiplier * correction;
  }

  /**
   * Compone encuadre responsive sobre la pose authored.
   *
   * La camara activa esta en posicion LOCAL p dentro del rig. Como el rig no
   * rota ni escala, su posicion mundial es p + t. Para conseguir p*m + offset
   * basta con t = p*(m-1) + offset. El multiplicador es una dolly real respecto
   * al origen (que es donde vive el shuriken), asi que la direccion de vista
   * authored se conserva; el offset XY es un desplazamiento tipo lens shift.
   */
  _applyResponsiveFraming(force: boolean = false) {
    if (!this._cameraRig) return;
    const camera = this.renderPass.camera;
    const profile = this._resolveProfile();
    this._activeProfile = profile;

    if (!profile || !camera || camera === this.debugCamera) {
      this._cameraRig.position.set(0, 0, 0);
      if (camera && camera.userData && camera.userData.authoredFov !== undefined &&
          camera.fov !== camera.userData.authoredFov) {
        camera.fov = camera.userData.authoredFov;
        camera.updateProjectionMatrix();
      }
      return;
    }

    const distance = this._effectiveDistance(profile);
    this._cameraRig.position
      .copy(camera.position)
      .multiplyScalar(distance - 1);
    this._cameraRig.position.x += profile.cameraX;
    this._cameraRig.position.y += profile.cameraY;

    const authoredFov = camera.userData.authoredFov !== undefined
      ? camera.userData.authoredFov : camera.fov;
    const targetFov = authoredFov + profile.fovOffset;
    if (force || Math.abs(camera.fov - targetFov) > 1e-6) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
  }

  /** Fuerza efectiva de interaccion: panel x perfil responsive. */
  _profileInteractionScale(kind: string) {
    const p = this._activeProfile;
    if (!p) return 1;
    return kind === 'pointer' ? p.pointerScale : p.grabScale;
  }

  /**
   * Fuerza la bandera de movimiento reducido. El adapter la usa para respetar
   * o ignorar la preferencia del sistema. NO cambia calidad visual: solo
   * gobierna que se reproduzca solo y si el pointer contribuye.
   */
  setReducedMotion(active: boolean) {
    this._reducedMotion = !!active;
    if (this._reducedMotion) {
      this._interaction.pointerTarget.set(0, 0);
      this._interaction.converged = false;
      if (this._motionDriving) this.motion.setMode('static');
    }
    this.invalidate();
    return this;
  }
  get reducedMotion() { return this._reducedMotion; }

  /** pointer / grab / pointerStrength / grabStrength / returnOnRelease */
  setInteractionConfig(config: any = {}) {
    const I = this._interaction;
    if (config.pointer !== undefined) I.pointerEnabled = !!config.pointer;
    if (config.grab !== undefined) I.grabEnabled = !!config.grab;
    if (config.pointerStrength !== undefined) I.pointerStrength = +config.pointerStrength;
    if (config.grabStrength !== undefined) I.grabStrength = +config.grabStrength;
    if (config.returnOnRelease !== undefined) I.returnOnRelease = !!config.returnOnRelease;
    if (!I.pointerEnabled) I.pointerTarget.set(0, 0);
    if (!I.grabEnabled) { I.grabTarget.set(0, 0); I.dragging = false; }
    I.converged = false;
    this.invalidate();
    return this;
  }

  resize(width: number, height: number) {
    this._width = width;
    this._height = height;
    const aspect = width / height;

    // Se mantiene el fov VERTICAL authored y solo se ajusta el aspect: el
    // encuadre vertical de Blender se respeta. La adaptacion responsive real
    // es de una fase posterior.
    this.debugCamera.aspect = aspect;
    this.debugCamera.updateProjectionMatrix();
    for (const camera of this.productionCameras.values()) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    // Cambiar de breakpoint solo recalcula el encuadre: ni GLB, ni renderer, ni
    // canvas, ni progreso, ni estado de playback se tocan.
    this._applyResponsiveFraming(true);
    this.invalidate();
    return this;
  }

  /** Senales de capacidad usadas por AUTO. Ninguna mide la GPU. */
  _capabilitySignals() {
    const mq = (query: string) =>
      typeof window !== 'undefined' && !!window.matchMedia &&
      window.matchMedia(query).matches;
    const nav: any = typeof navigator !== 'undefined' ? navigator : {};
    let webgl2 = false;
    try {
      webgl2 = !!(this.renderer && this.renderer.getContext() &&
        typeof WebGL2RenderingContext !== 'undefined' &&
        this.renderer.getContext() instanceof WebGL2RenderingContext);
    } catch (error) { webgl2 = false; }
    return {
      width: this._width,
      height: this._height,
      dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      coarsePointer: mq('(pointer: coarse)'),
      noHover: mq('(hover: none)'),
      cores: nav.hardwareConcurrency || 0,
      memoryGb: nav.deviceMemory || 0,
      webgl2,
      reducedMotion: this._reducedMotion,
    };
  }

  /** Tier deterministico a partir de capacidades. Ver AUTO_QUALITY. */
  _selectAutoQuality() {
    const s = this._capabilitySignals();
    if (!s.webgl2) return 'LOW';
    if (s.coarsePointer && s.width < AUTO_QUALITY.mobileMaxWidth) return 'LOW';
    if (s.coarsePointer) return 'MEDIUM';
    if (s.dpr >= AUTO_QUALITY.largeRetinaMinDpr &&
        s.width >= AUTO_QUALITY.largeRetinaMinWidth) return 'MEDIUM';
    if (s.cores > 0 && s.cores <= AUTO_QUALITY.lowCores) return 'MEDIUM';
    if (s.memoryGb > 0 && s.memoryGb <= AUTO_QUALITY.lowMemoryGb) return 'MEDIUM';
    return 'HIGH';
  }

  /** 'AUTO' | 'HIGH' | 'MEDIUM' | 'LOW' */
  setQuality(level: string) {
    this._requestedQuality = level;
    const resolved = level === 'AUTO' ? this._selectAutoQuality() : level;
    const tier = (QUALITY as any)[resolved];
    if (!tier) return this;
    this._quality = resolved;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.maxPixelRatio));
    (this.renderer as any).transmissionResolutionScale = tier.transmissionResolutionScale;
    this.bloomPass.enabled = tier.bloom;

    if (!this.environment.equirect || this.environment.resolution !== tier.environmentResolution) {
      this.environment.build(this.scene, { resolution: tier.environmentResolution });
    }
    this.resize(this._width, this._height);   // ya invalida
    return this;
  }
  get quality() { return this._quality; }

  /** 'CAM_Hero' | 'CAM_Front' | 'DEBUG' */
  useCamera(name: string) {
    const camera = name === DEBUG_CAMERA ? this.debugCamera : this.productionCameras.get(name);
    if (!camera) return this;
    this.activeCameraName = name;
    this.renderPass.camera = camera;
    this.controls.enabled = name === DEBUG_CAMERA;
    this._applyResponsiveFraming(true);
    // La camara DEBUG usa orbit controls con damping: necesita frames continuos.
    // Se sincroniza en vez de imponer, para no cortar un INTRO o un LOOP vivo.
    this._syncRenderMode();
    this.invalidate();
    return this;
  }
  get camera() { return this.renderPass.camera; }
  get isDebugCamera() { return this.activeCameraName === DEBUG_CAMERA; }

  start() {
    if (this._running || this._disposed) return this;
    this._running = true;
    if (this._renderMode === 'continuous' && this._documentVisible) {
      this._enterContinuous();
    } else {
      // Al volver de offscreen se redibuja la pose actual una sola vez.
      this.invalidate();
    }
    return this;
  }

  stop() {
    this._running = false;
    this._suspendFrames();
    return this;
  }

  /**
   * Marca la escena como sucia. En DEMAND programa como mucho UN frame, aunque
   * se llame veinte veces dentro del mismo frame del navegador: ahi esta la
   * coalescencia del scroll. El valor de progress sigue siendo continuo; lo que
   * se colapsa son los renders redundantes, no el progreso.
   */
  invalidate() {
    if (this._disposed) return this;
    this._invalidateCount++;
    this._needsRender = true;
    if (this._renderMode === 'demand' && this._running && this._documentVisible) {
      this._scheduleFrame();
    }
    return this;
  }

  /** 'demand' | 'continuous' */
  setRenderMode(mode: 'demand' | 'continuous') {
    if (mode !== 'demand' && mode !== 'continuous') return this;
    const changed = mode !== this._renderMode;
    this._renderMode = mode;
    if (!this._running || this._disposed) return this;

    if (mode === 'continuous') {
      // Se re-arma aunque el modo YA fuera 'continuous'. El bucle pudo quedar
      // suspendido por visibilidad o por stop(), y en ese caso _renderMode
      // miente: dice continuous pero no hay ningun rAF vivo. Comparar solo el
      // modo dejaba el loop muerto para siempre.
      if (this._documentVisible && !this._continuousArmed) this._enterContinuous();
    } else if (changed) {
      this._continuousArmed = false;
      this.renderer.setAnimationLoop(null);
      this.invalidate();          // un ultimo frame con la pose final
    }
    return this;
  }
  get renderMode() { return this._renderMode; }

  /**
   * Estado de playback -> modo de render. Unico sitio donde se decide, para que
   * ni la camara ni un cambio de clip puedan dejar el loop mal configurado.
   */
  _setPlaybackState(state: string) {
    this._playbackState = state;
    this._syncRenderMode();
    this.invalidate();
    return this;
  }

  _syncRenderMode() {
    const s = this._playbackState;
    const needsFrames =
      this.controls.enabled ||
      this._motionDriving ||
      s === PLAYBACK_STATE.INTRO ||
      s === PLAYBACK_STATE.LOOP ||
      s === PLAYBACK_STATE.CINEMATIC;
    this.setRenderMode(needsFrames ? 'continuous' : 'demand');
    return this;
  }

  _enterContinuous() {
    this._cancelScheduledFrame();
    this._clock.getDelta();       // descarta el salto acumulado mientras paraba
    this.renderer.setAnimationLoop(this._continuousLoop);
    this._continuousArmed = true;
  }

  _suspendFrames() {
    this.renderer.setAnimationLoop(null);
    this._continuousArmed = false;
    this._cancelScheduledFrame();
  }

  _scheduleFrame() {
    if (this._frameHandle !== null) return;
    this._frameHandle = requestAnimationFrame(this._demandFrame);
  }

  _cancelScheduledFrame() {
    if (this._frameHandle === null) return;
    cancelAnimationFrame(this._frameHandle);
    this._frameHandle = null;
  }

  _demandFrame() {
    this._frameHandle = null;
    if (this._disposed || !this._running || !this._needsRender) return;
    if (this._renderMode !== 'demand') return;
    this._needsRender = false;
    // delta 0: en scrub el tiempo del clip lo fija setProgress, no el reloj.
    this._renderFrame(0);
  }

  /** Render sincrono, para captura y medicion deterministas. */
  renderOnce() {
    this._applyInteractionPose();
    this._applyResponsiveFraming();
    this.renderer.info.reset();
    this.composer.render();
    this._snapshotRenderInfo();
    return this;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.stop();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this.animation && this.animation.mixer) {
      this.animation.mixer.removeEventListener('finished', this._onClipFinished);
    }
    this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLostEvent);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this._onContextRestoredEvent);
    this.controls.dispose();
    if (this.motion) this.motion.dispose();
    if (this.animation) this.animation.dispose();
    this.glass.dispose();              // libera el parche de dispersion
    this.environment.dispose();
    this.scene.traverse((object: any) => {
      if (object.isMesh) {
        object.geometry.dispose();
        const list = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of list) if (material) material.dispose();
      }
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ================================================================ stats
  get stats() {
    const info = this.renderer.info;
    const frames: number[] = this._frameTimes;
    const avg = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
    return {
      baselineId: this.baselineId,
      quality: this._quality,
      requestedQuality: this._requestedQuality,
      effectiveQuality: this._quality,
      effectiveDpr: this.renderer.getPixelRatio(),
      framebuffer: [
        Math.round(this._width * this.renderer.getPixelRatio()),
        Math.round(this._height * this.renderer.getPixelRatio()),
      ],
      webglAvailable: !this._contextLost,
      contextLost: this._contextLost,
      contextRestoreAttempts: this._contextRestoreAttempts,
      autoSignals: this._capabilitySignals(),
      pixelRatio: this.renderer.getPixelRatio(),
      size: [this._width, this._height],
      transmissionResolutionScale: (this.renderer as any).transmissionResolutionScale,
      environmentResolution: this.environment.resolution,
      bloom: this.bloomPass.enabled,
      drawCalls: this._renderSnapshot.calls,
      triangles: this._renderSnapshot.triangles,
      programs: info.programs ? info.programs.length : 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      // Tiempo de SUBMIT en CPU alrededor de composer.render(). No es el
      // tiempo de frame de la GPU y no debe leerse como FPS.
      cpuSubmitMs: +avg.toFixed(3),
      renderMode: this._renderMode,
      continuousArmed: this._continuousArmed,
      isRunning: this._running,
      isDocumentVisible: this._documentVisible,
      isPlaying: this.animation ? this.animation.mode === MODE.PLAYBACK && !this.animation.paused : false,
      needsRender: this._needsRender,
      renderCount: this._renderCount,
      invalidateCount: this._invalidateCount,
      lastProgress: this.animation ? this.animation.progress : 0,
      pointer: [+this._interaction.pointerCurrent.x.toFixed(4), +this._interaction.pointerCurrent.y.toFixed(4)],
      grab: [+this._interaction.grabCurrent.x.toFixed(4), +this._interaction.grabCurrent.y.toFixed(4)],
      dragging: this._interaction.dragging,
      interactionSettled: this._interaction.converged,
      playbackState: this._playbackState,
      introClip: this._sequence.intro,
      loopClip: this._sequence.loop,
      reducedMotion: this._reducedMotion,
      clipNames: this.animation ? this.animation.clipNames : [],
      responsiveMode: this._responsiveMode,
      responsiveProfile: this._activeProfile ? this._activeProfile.name : 'off',
      aspect: this._height > 0 ? +(this._width / this._height).toFixed(3) : 0,
      distanceMultiplier: this._activeProfile
        ? +this._effectiveDistance(this._activeProfile).toFixed(3) : 1,
      fovOffset: this._activeProfile ? this._activeProfile.fovOffset : 0,
      cameraOffset: this._cameraRig
        ? [+this._cameraRig.position.x.toFixed(3),
           +this._cameraRig.position.y.toFixed(3),
           +this._cameraRig.position.z.toFixed(3)]
        : [0, 0, 0],
      effectivePointerScale: this._profileInteractionScale('pointer'),
      effectiveGrabScale: this._profileInteractionScale('grab'),
      interactionYawDeg: this._interactionRoot
        ? +THREE.MathUtils.radToDeg(this._interactionRoot.rotation.y).toFixed(3) : 0,
      interactionPitchDeg: this._interactionRoot
        ? +THREE.MathUtils.radToDeg(this._interactionRoot.rotation.x).toFixed(3) : 0,
      width: this._width,
      height: this._height,
      camera: this.activeCameraName,
      mode: this.animation ? this.animation.mode : null,
      clip: this.animation ? this.animation.activeClip : null,
      progress: this.animation ? +this.animation.progress.toFixed(4) : 0,
      clipTime: this.animation ? +this.animation.clipTime.toFixed(4) : 0,
      dispersionPatch: dispersionPatchStatus(),
    };
  }

  /** Contraste GLB vs runtime, para el HUD y el informe. */
  get report() {
    return {
      baselineId: this.baselineId,
      parentBaseline: this.parentBaselineId,
      productionDifferences: PRODUCTION_01.differences,
      glbExpected: GLB_SOURCE.material,
      glbActual: this.glass.getSourceValues(),
      runtimeOverrides: OPTICAL_IRIDESCENT_GLASS.overrides,
      cameras: {
        production: [...this.productionCameras.keys()],
        debug: DEBUG_CAMERA,
        active: this.activeCameraName,
      },
      animations: this.animation ? this.animation.verifyDurations() : [],
      // Inventario real de clips del GLB: nombre, duracion y numero de tracks.
      // Es la fuente para decidir intro/loop; no se inventa ninguno.
      clipInventory: this.animation
        ? [...this.animation.clips.values()].map((clip: any) => ({
            name: clip.name,
            duration: +clip.duration.toFixed(3),
            tracks: clip.tracks.length,
          }))
        : [],
      playbackState: this._playbackState,
    };
  }

  _snapshotRenderInfo() {
    const r = this.renderer.info.render;
    this._renderSnapshot.calls = r.calls;
    this._renderSnapshot.triangles = r.triangles;
  }

  // ================================================================= loop
  /**
   * Avanza el suavizado. Devuelve true cuando ya no hace falta otro frame.
   * Reloj propio en tiempo real: independiente del reloj de clip, para que el
   * scrub siga siendo muestreo absoluto sin acumulacion.
   */
  _advanceInteraction() {
    const I = this._interaction;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this._interactionTime) / 1000));
    this._interactionTime = now;

    // Mientras se agarra, el puntero no pelea: su objetivo es neutro.
    const wantPointer = I.pointerEnabled && !I.dragging;
    const px = wantPointer ? I.pointerTarget.x : 0;
    const py = wantPointer ? I.pointerTarget.y : 0;

    const kP = 1 - Math.exp(-dt / INTERACTION.pointer.tauSeconds);
    I.pointerCurrent.x += (px - I.pointerCurrent.x) * kP;
    I.pointerCurrent.y += (py - I.pointerCurrent.y) * kP;

    if (I.dragging) {
      I.grabCurrent.copy(I.grabTarget);      // 1:1, sin suavizado
    } else {
      const kG = 1 - Math.exp(-dt / INTERACTION.grab.returnTauSeconds);
      I.grabCurrent.x += (I.grabTarget.x - I.grabCurrent.x) * kG;
      I.grabCurrent.y += (I.grabTarget.y - I.grabCurrent.y) * kG;
    }

    const eps = INTERACTION.epsilon;
    let converged = true;
    if (Math.abs(I.pointerCurrent.x - px) < eps && Math.abs(I.pointerCurrent.y - py) < eps) {
      I.pointerCurrent.set(px, py);
    } else converged = false;
    if (Math.abs(I.grabCurrent.x - I.grabTarget.x) < eps &&
        Math.abs(I.grabCurrent.y - I.grabTarget.y) < eps) {
      I.grabCurrent.copy(I.grabTarget);
    } else converged = false;

    I.converged = converged;
    this._applyInteractionPose();
    return converged;
  }

  /** Escribe la rotacion del rig. No avanza tiempo: solo compone. */
  _applyInteractionPose() {
    if (!this._interactionRoot) return;
    const I = this._interaction;
    const p = I.pointerEnabled ? I.pointerStrength * this._profileInteractionScale('pointer') : 0;
    const g = I.grabEnabled ? I.grabStrength * this._profileInteractionScale('grab') : 0;
    const yawDeg =
      I.pointerCurrent.x * INTERACTION.pointer.yawDegrees * p +
      I.grabCurrent.x * INTERACTION.grab.yawDegrees * g;
    const pitchDeg =
      -I.pointerCurrent.y * INTERACTION.pointer.pitchDegrees * p +
      -I.grabCurrent.y * INTERACTION.grab.pitchDegrees * g;
    this._interactionRoot.rotation.set(
      THREE.MathUtils.degToRad(pitchDeg),
      THREE.MathUtils.degToRad(yawDeg),
      0
    );
  }

  _continuousLoop() {
    this._renderFrame(this._clock.getDelta());
  }

  /**
   * Un frame. Identico al _loop original salvo que el delta se recibe: en
   * CONTINUOUS viene del reloj, en DEMAND es 0 porque el scrub no avanza tiempo.
   */
  _renderFrame(delta: number) {
    const t0 = performance.now();

    // Convergencia por invalidaciones sucesivas, NO por un loop permanente:
    // mientras el suavizado se mueve pide exactamente un frame mas; cuando
    // llega, deja de pedirlos y se vuelve solo a reposo.
    const settled = this._advanceInteraction();

    if (this._motionDriving && this.motion) this.motion.update(delta);
    else this.animation.update(delta);
    // Despues del mixer: el rig compone sobre la pose que Blender acaba de
    // escribir en la camara. Nunca antes, o se usaria la pose del frame previo.
    this._applyResponsiveFraming();
    if (this.controls.enabled) this.controls.update();
    this.renderer.info.reset();
    this.composer.render();

    this._snapshotRenderInfo();
    this._renderCount++;
    if (!settled) this.invalidate();

    const frameMs = performance.now() - t0;
    this._frameTimes.push(frameMs);
    if (this._frameTimes.length > 90) this._frameTimes.shift();
  }
}
