import GUI from 'three/addons/libs/lil-gui.module.min.js';
import { ShurikenExperience } from './shuriken-experience.js';
import { OPTICAL_IRIDESCENT_GLASS, VISIBLE_BACKGROUND, QUALITY, BLOOM, RENDERER } from './baseline.js';

/**
 * BOOTSTRAP + DEBUG UI
 * ====================
 * Este archivo NO contiene logica de look ni de runtime: solo crea la
 * experiencia y le pone controles de depuracion encima. Se puede borrar entero
 * sin afectar a ShurikenExperience.
 */

const container = document.getElementById('app');

const experience = await ShurikenExperience.create({
  container,
  glbUrl: '/assets/shuriken.glb',
  width: window.innerWidth,
  height: window.innerHeight,
});

window.__exp = experience;

addEventListener('resize', () => experience.resize(window.innerWidth, window.innerHeight));

addEventListener('pointermove', (event) => {
  experience.setPointer(
    (event.clientX / window.innerWidth) * 2 - 1,
    -(event.clientY / window.innerHeight) * 2 + 1
  );
});

// ---------------------------------------------------------------------- GUI
const gui = new GUI({ title: 'Shuriken — debug' });

const scrub = { progress: 0 };
const fScrub = gui.addFolder('MASTER_SCROLL (external scrub)');
const progressController = fScrub
  .add(scrub, 'progress', 0, 1, 0.001)
  .name('progress 0 -> 1')
  .onChange((v) => experience.setProgress(v));

// Sin smoothing, sin spring, sin damping: progreso directo.
for (const p of [0, 0.25, 0.5, 0.75, 1]) {
  fScrub.add({
    go: () => { scrub.progress = p; progressController.updateDisplay(); experience.setProgress(p); },
  }, 'go').name(`set ${(p * 100).toFixed(0)}%`);
}

const fCine = gui.addFolder('CINEMATIC_HERO (time playback)');
fCine.add({ play: () => experience.play('CINEMATIC_HERO') }, 'play').name('play');
fCine.add({ loop: () => experience.play('CINEMATIC_HERO', { loop: true }) }, 'loop').name('play (loop)');
fCine.add({ pause: () => experience.pause() }, 'pause').name('pause');
fCine.add({ resume: () => experience.resume() }, 'resume').name('resume');
fCine.add({
  reset: () => { scrub.progress = 0; progressController.updateDisplay(); experience.reset(); },
}, 'reset').name('reset -> scrub 0');

const state = {
  camera: 'CAM_Hero',
  quality: experience.quality,
  background: VISIBLE_BACKGROUND.default,
  showOpticalBackdrop: false,
  dispersionGain: OPTICAL_IRIDESCENT_GLASS.overrides.dispersionGain,
  exposure: RENDERER.toneMappingExposure,
  bloom: BLOOM.strength,
};

const fCam = gui.addFolder('Camera');
fCam.add(state, 'camera', ['CAM_Hero', 'CAM_Front', 'DEBUG'])
  .name('PRODUCTION / DEBUG')
  .onChange((v) => experience.useCamera(v));

const fPerf = gui.addFolder('Quality');
fPerf.add(state, 'quality', Object.keys(QUALITY)).onChange((v) => experience.setQuality(v));

// Todo lo de aqui abajo ROMPE el baseline a proposito. "restore baseline" vuelve.
const fLook = gui.addFolder('Look-dev (rompe el baseline)');
fLook.add(state, 'dispersionGain', 0, 30, 0.5).name('dispersionGain (9-12)')
  .onChange((v) => experience.glass.setDispersionGain(v));
fLook.add(state, 'background', Object.keys(VISIBLE_BACKGROUND.styles)).name('fondo visible')
  .onChange((v) => experience.environment.setVisibleBackground(v));
fLook.add(state, 'showOpticalBackdrop').name('ver env optico')
  .onChange((v) => { experience.environment.showOpticalBackdrop = v; });
fLook.add(state, 'exposure', 0.2, 3, 0.01)
  .onChange((v) => { experience.renderer.toneMappingExposure = v; });
fLook.add(state, 'bloom', 0, 1.5, 0.01)
  .onChange((v) => { experience.bloomPass.strength = v; });
fLook.add({
  restore: () => {
    state.dispersionGain = OPTICAL_IRIDESCENT_GLASS.overrides.dispersionGain;
    state.background = VISIBLE_BACKGROUND.default;
    state.showOpticalBackdrop = false;
    state.exposure = RENDERER.toneMappingExposure;
    state.bloom = BLOOM.strength;
    experience.glass.setDispersionGain(state.dispersionGain);
    experience.environment.setVisibleBackground(state.background);
    experience.environment.showOpticalBackdrop = false;
    experience.renderer.toneMappingExposure = state.exposure;
    experience.bloomPass.strength = state.bloom;
    fLook.controllers.forEach((c) => c.updateDisplay());
  },
}, 'restore').name('restore baseline');
fLook.close();

// ---------------------------------------------------------------------- HUD
const hud = document.getElementById('hud-body');
const durations = experience.animation.verifyDurations();

function renderHUD() {
  const s = experience.stats;
  const rows = [
    ['baseline', s.baselineId],
    ['parent', experience.parentBaselineId],
    ['preset', experience.glass.name],
    ['&mdash;', ''],
    ['mode', `${s.mode} &middot; ${s.clip || '-'}`],
    ['progress', `${s.progress} &rarr; ${s.clipTime}s`],
    ['camera', s.camera === 'DEBUG'
      ? '<span class="no">DEBUG</span>'
      : `<span class="ok">${s.camera}</span> (production)`],
    ['&mdash;', ''],
    ...durations.map((d) => [
      d.name,
      `${d.actual.toFixed(3)}s ${d.ok ? '<span class="ok">OK</span>' : `<span class="no">!= ${d.expected}</span>`}`,
    ]),
    ['&mdash;', ''],
    ['quality', s.quality],
    ['dpr', s.pixelRatio],
    ['transm. scale', s.transmissionResolutionScale],
    ['env res', s.environmentResolution],
    ['bloom', s.bloom ? 'on' : 'off'],
    ['draw calls', s.drawCalls],
    ['triangles', s.triangles],
    ['cpu frame', `${s.cpuFrameMs} ms (~${s.fps} fps)`],
    ['disp. patch', `${s.dispersionPatch.installed ? 'installed' : 'off'} &middot; refs ${s.dispersionPatch.refCount}`],
  ];
  hud.innerHTML = '<table>' + rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('') + '</table>';
}
renderHUD();
setInterval(renderHUD, 500);

// ------------------------------------------------------------- utilidades
// Captura y benchmark, usados desde herramientas externas.
window.__shot = async (name) => {
  experience.renderOnce();
  await fetch('/save/' + name, {
    method: 'POST',
    body: experience.renderer.domElement.toDataURL('image/png'),
  });
  return 'ok';
};

/**
 * Benchmark sincrono. Renderiza N frames y fuerza sincronizacion con la GPU
 * (readPixels de 1px) para que el tiempo medido incluya el trabajo de GPU y no
 * solo el envio de comandos. Es una aproximacion, no un profiler.
 */
window.__bench = (frames = 40) => {
  const gl = experience.renderer.getContext();
  const pixel = new Uint8Array(4);
  experience.renderOnce();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);   // warm-up + sync
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) experience.renderOnce();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);   // sync final
  const total = performance.now() - t0;
  const s = experience.stats;
  return {
    frames,
    msPerFrame: +(total / frames).toFixed(2),
    fps: +(1000 * frames / total).toFixed(1),
    quality: s.quality,
    dpr: s.pixelRatio,
    size: s.size,
    transmissionResolutionScale: s.transmissionResolutionScale,
    environmentResolution: s.environmentResolution,
    bloom: s.bloom,
    drawCalls: s.drawCalls,
    triangles: s.triangles,
  };
};
