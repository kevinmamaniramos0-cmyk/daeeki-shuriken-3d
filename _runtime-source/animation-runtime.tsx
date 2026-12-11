import * as THREE from 'three';
import { ANIMATION } from "./baseline";

/**
 * ANIMATION RUNTIME
 * =================
 *
 * Reproduce las animaciones REALES exportadas dentro del GLB. No se reconstruye
 * nada a mano: ni camera.position, ni model.rotation, ni blade.translation. Todo
 * eso esta authored en los clips de Blender y three solo los evalua.
 *
 * Dos modos, mutuamente excluyentes:
 *
 *   SCRUB      MASTER_SCROLL. No avanza solo. Se samplea en cualquier instante
 *              desde fuera con setProgress(0..1). Funciona igual hacia delante
 *              que hacia atras porque no acumula: se fija action.time absoluto
 *              y se evalua con mixer.update(0).
 *
 *   PLAYBACK   CINEMATIC_HERO. Reproduccion temporal normal a velocidad 1,
 *              con pausa, reinicio y loop opcional.
 */

export const MODE = Object.freeze({ IDLE: 'idle', SCRUB: 'scrub', PLAYBACK: 'playback' });

export class AnimationRuntime {
  declare mixer: any
  declare clips: Map<string, any>
  declare mode: string
  declare _activeAction: any
  declare _activeName: any
  declare _progress: number
  declare _paused: boolean

  /**
   * @param {THREE.Object3D} root  la escena del GLB (raiz de binding)
   * @param {THREE.AnimationClip[]} clips  gltf.animations, sin tocar
   */
  constructor(root: any, clips: any[]) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = new Map<string, any>();
    for (const clip of clips) this.clips.set(clip.name, clip);

    this.mode = MODE.IDLE;
    this._activeAction = null as any;
    this._activeName = null as any;
    this._progress = 0;
    this._paused = false;
  }

  get clipNames() { return [...this.clips.keys()]; }
  get activeClip() { return this._activeName; }
  get progress() { return this._progress; }
  get paused() { return this._paused; }

  /** Duracion real leida del clip, no la esperada. */
  duration(name: string) {
    const clip = this.clips.get(name);
    return clip ? clip.duration : null;
  }

  /**
   * Verifica las duraciones contra lo esperado en el baseline.
   * @returns {{name, expected, actual, ok}[]}
   */
  verifyDurations() {
    return Object.entries(ANIMATION.expectedDurations).map(([name, expected]) => {
      const actual = this.duration(name);
      return {
        name,
        expected,
        actual,
        ok: actual !== null && Math.abs(actual - expected) <= ANIMATION.durationToleranceSeconds,
      };
    });
  }

  _takeAction(name: string) {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`[AnimationRuntime] clip "${name}" no existe en el GLB`);
    this.mixer.stopAllAction();
    const action = this.mixer.clipAction(clip);
    action.reset();
    this._activeAction = action;
    this._activeName = name;
    return action;
  }

  // ----------------------------------------------------------------- SCRUB
  /**
   * Entra en modo scrub sobre un clip. El clip NO se reproduce: queda en pausa
   * a la espera de setProgress().
   */
  enterScrub(name: string = ANIMATION.scrubClip) {
    const action = this._takeAction(name);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;   // conserva la pose final exacta en p=1
    action.enabled = true;
    action.play();
    action.paused = true;              // el mixer no avanza este clip por si solo
    this.mode = MODE.SCRUB;
    this._paused = true;
    this.setProgress(this._progress);
    return this;
  }

  /**
   * @param {number} value 0..1 -> tiempo de clip 0..duration
   * Sampleo absoluto: sirve en cualquier orden y hacia atras.
   */
  setProgress(value: number) {
    this._progress = THREE.MathUtils.clamp(value, 0, 1);
    if (this.mode !== MODE.SCRUB || !this._activeAction) return this;
    const clip = this.clips.get(this._activeName);
    this._activeAction.paused = true;
    this._activeAction.time = this._progress * clip.duration;
    this.mixer.update(0);              // evalua sin avanzar tiempo
    return this;
  }

  /** Tiempo de clip actual en segundos, para verificacion. */
  get clipTime() {
    return this._activeAction ? this._activeAction.time : 0;
  }

  // -------------------------------------------------------------- PLAYBACK
  /** Reproduccion temporal normal. No se mezcla con el modo scrub. */
  play(name: string = ANIMATION.cinematicClip, { loop = false, timeScale = 1 }: any = {}) {
    const action = this._takeAction(name);
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.timeScale = timeScale;
    action.enabled = true;
    action.paused = false;
    action.play();
    this.mode = MODE.PLAYBACK;
    this._paused = false;
    return this;
  }

  pause() {
    if (this._activeAction) this._activeAction.paused = true;
    this._paused = true;
    return this;
  }

  resume() {
    if (this.mode !== MODE.PLAYBACK) return this;
    if (this._activeAction) this._activeAction.paused = false;
    this._paused = false;
    return this;
  }

  /** Vuelve al frame 0 del clip activo sin cambiar de modo. */
  reset() {
    if (!this._activeAction) return this;
    this._activeAction.reset();
    if (this.mode === MODE.SCRUB) {
      this._progress = 0;
      this._activeAction.paused = true;
      this._activeAction.play();
      this.setProgress(0);
    } else {
      this._activeAction.paused = this._paused;
      this._activeAction.play();
      this.mixer.update(0);
    }
    return this;
  }

  stop() {
    this.mixer.stopAllAction();
    this._activeAction = null;
    this._activeName = null;
    this.mode = MODE.IDLE;
    return this;
  }

  /** Solo avanza tiempo en PLAYBACK. En SCRUB el delta se ignora a proposito. */
  update(deltaSeconds: number) {
    if (this.mode === MODE.PLAYBACK && !this._paused) this.mixer.update(deltaSeconds);
    return this;
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.clips.clear();
    this._activeAction = null;
  }
}
