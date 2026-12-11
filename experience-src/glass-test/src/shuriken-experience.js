import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  BASELINE_ID, PRODUCTION_ID, PRODUCTION_01, GLB_SOURCE, OPTICAL_IRIDESCENT_GLASS,
  RENDERER, BLOOM, CAMERAS, QUALITY, DEFAULT_QUALITY, ANIMATION,
} from './baseline.js';
import { GlassRuntime, collectGlassMaterials } from './glass-runtime.js';
import { EnvironmentRuntime } from './environment-runtime.js';
import { AnimationRuntime, MODE } from './animation-runtime.js';
import { dispersionPatchStatus } from './dispersion-patch.js';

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

export class ShurikenExperience {
  static async create(options) {
    const experience = new ShurikenExperience(options);
    await experience._load();
    return experience;
  }

  constructor({
    container,
    glbUrl = '/assets/shuriken.glb',
    quality = DEFAULT_QUALITY,
    width = container.clientWidth || window.innerWidth,
    height = container.clientHeight || window.innerHeight,
  }) {
    this.container = container;
    this.glbUrl = glbUrl;
    this.baselineId = PRODUCTION_ID;
    this.parentBaselineId = BASELINE_ID;

    this._width = width;
    this._height = height;
    this._quality = quality;
    this._pointer = new THREE.Vector2(0, 0);
    this._running = false;
    this._disposed = false;
    this._frameTimes = [];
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
    this.renderer.outputColorSpace = THREE[RENDERER.outputColorSpace];
    this.renderer.toneMapping = THREE[RENDERER.toneMapping];
    this.renderer.toneMappingExposure = RENDERER.toneMappingExposure;
    this.renderer.setSize(width, height);
    // Reset manual: three lo hace en cada renderer.render(), y con EffectComposer
    // eso deja info.render con los datos del ultimo quad de post, no del frame.
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // ------------------------------------------------------------- post
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, null);
    this.composer.addPass(this.renderPass);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height), BLOOM.strength, BLOOM.radius, BLOOM.threshold
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // ------------------------------------------------------ environment
    // El predicado de pase lo aporta la experiencia porque es quien conoce el
    // composer: cualquier render target que no sea suyo es el de transmision.
    this.environment = new EnvironmentRuntime(this.renderer, (rt) =>
      rt === null || rt === this.composer.renderTarget1 || rt === this.composer.renderTarget2
    );

    // ----------------------------------------------------- debug camera
    const d = CAMERAS.debug;
    this.debugCamera = new THREE.PerspectiveCamera(d.fov, width / height, d.near, d.far);
    this.debugCamera.name = DEBUG_CAMERA;
    this.debugCamera.position.fromArray(d.position);
    this.debugCamera.lookAt(...d.target);

    this.controls = new OrbitControls(this.debugCamera, this.renderer.domElement);
    this.controls.target.set(...d.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 18;
    this.controls.enabled = false;          // solo activo con la camara DEBUG
    this.controls.update();

    this.productionCameras = new Map();
    this.activeCameraName = null;

    this.glass = new GlassRuntime(OPTICAL_IRIDESCENT_GLASS);
    this.animation = null;
    this.model = null;

    this._clock = new THREE.Clock();
    this._loop = this._loop.bind(this);
  }

  // ====================================================== carga del GLB
  async _load() {
    const gltf = await new GLTFLoader().loadAsync(this.glbUrl);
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
    gltf.scene.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });

    // Seleccion de materiales explicita: MAT_GLASS_*
    const glassMaterials = collectGlassMaterials(gltf.scene, /^MAT_GLASS_/);
    this.glass.enhance(glassMaterials);

    // Animaciones reales del GLB. Nada reconstruido a mano.
    this.animation = new AnimationRuntime(gltf.scene, gltf.animations);
    this.animation.enterScrub(ANIMATION.scrubClip);

    this.setQuality(this._quality);
    this.useCamera(CAMERAS.scrubCamera);
    this.resize(this._width, this._height);
    this.start();
    return this;
  }

  // ============================================================ API publica

  /**
   * Scrub externo de MASTER_SCROLL. value 0..1 -> tiempo de clip 0..duration.
   * Sampleo absoluto: correcto en cualquier orden, tambien hacia atras.
   * No aplica smoothing: es progreso directo, a proposito.
   */
  setProgress(value) {
    if (this.animation.mode !== MODE.SCRUB) this.animation.enterScrub(ANIMATION.scrubClip);
    this.animation.setProgress(value);
    return this;
  }

  /** Reproduccion temporal normal (CINEMATIC_HERO). Modo distinto del scrub. */
  play(name = ANIMATION.cinematicClip, options = {}) {
    this.animation.play(name, options);
    return this;
  }

  pause() { this.animation.pause(); return this; }
  resume() { this.animation.resume(); return this; }

  /** Vuelve al estado inicial: scrub en 0 y camara de produccion por defecto. */
  reset() {
    this.animation.enterScrub(ANIMATION.scrubClip);
    this.animation.setProgress(0);
    this.useCamera(CAMERAS.scrubCamera);
    return this;
  }

  /**
   * Puntero normalizado (-1..1). Se almacena y se expone, pero todavia NO esta
   * conectado a nada visual: la interaccion por puntero es de la fase siguiente.
   */
  setPointer(x, y) {
    this._pointer.set(
      THREE.MathUtils.clamp(x, -1, 1),
      THREE.MathUtils.clamp(y, -1, 1)
    );
    return this;
  }
  get pointer() { return this._pointer.clone(); }

  resize(width, height) {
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
    return this;
  }

  /** 'HIGH' | 'MEDIUM' | 'LOW' */
  setQuality(level) {
    const tier = QUALITY[level];
    if (!tier) return this;
    this._quality = level;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.maxPixelRatio));
    this.renderer.transmissionResolutionScale = tier.transmissionResolutionScale;
    this.bloomPass.enabled = tier.bloom;

    if (!this.environment.equirect || this.environment.resolution !== tier.environmentResolution) {
      this.environment.build(this.scene, { resolution: tier.environmentResolution });
    }
    this.resize(this._width, this._height);
    return this;
  }
  get quality() { return this._quality; }

  /** 'CAM_Hero' | 'CAM_Front' | 'DEBUG' */
  useCamera(name) {
    const camera = name === DEBUG_CAMERA ? this.debugCamera : this.productionCameras.get(name);
    if (!camera) return this;
    this.activeCameraName = name;
    this.renderPass.camera = camera;
    this.controls.enabled = name === DEBUG_CAMERA;
    return this;
  }
  get camera() { return this.renderPass.camera; }
  get isDebugCamera() { return this.activeCameraName === DEBUG_CAMERA; }

  start() {
    if (this._running || this._disposed) return this;
    this._running = true;
    this._clock.getDelta();
    this.renderer.setAnimationLoop(this._loop);
    return this;
  }

  stop() {
    this._running = false;
    this.renderer.setAnimationLoop(null);
    return this;
  }

  /** Render sincrono, para captura y medicion deterministas. */
  renderOnce() {
    this.renderer.info.reset();
    this.composer.render();
    this._snapshotRenderInfo();
    return this;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.stop();
    this.controls.dispose();
    if (this.animation) this.animation.dispose();
    this.glass.dispose();              // libera el parche de dispersion
    this.environment.dispose();
    this.scene.traverse((object) => {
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
    const frames = this._frameTimes;
    const avg = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
    return {
      baselineId: this.baselineId,
      quality: this._quality,
      pixelRatio: this.renderer.getPixelRatio(),
      size: [this._width, this._height],
      transmissionResolutionScale: this.renderer.transmissionResolutionScale,
      environmentResolution: this.environment.resolution,
      bloom: this.bloomPass.enabled,
      drawCalls: this._renderSnapshot.calls,
      triangles: this._renderSnapshot.triangles,
      programs: info.programs ? info.programs.length : 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      cpuFrameMs: +avg.toFixed(2),
      fps: avg > 0 ? +(1000 / avg).toFixed(1) : 0,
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
    };
  }

  _snapshotRenderInfo() {
    const r = this.renderer.info.render;
    this._renderSnapshot.calls = r.calls;
    this._renderSnapshot.triangles = r.triangles;
  }

  // ================================================================= loop
  _loop() {
    const t0 = performance.now();
    const delta = this._clock.getDelta();

    this.animation.update(delta);
    if (this.controls.enabled) this.controls.update();
    this.renderer.info.reset();
    this.composer.render();

    this._snapshotRenderInfo();

    const frameMs = performance.now() - t0;
    this._frameTimes.push(frameMs);
    if (this._frameTimes.length > 90) this._frameTimes.shift();
  }
}
