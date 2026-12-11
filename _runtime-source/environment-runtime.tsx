import * as THREE from 'three';
import { OPTICAL_STUDIO, VISIBLE_BACKGROUND, REFRACTION_ROLLOFF } from "./baseline";

/**
 * ENVIRONMENT RUNTIME
 * ===================
 *
 * Mantiene separadas dos cosas que se confunden con facilidad:
 *
 *   VISIBLE BACKGROUND   lo que el usuario ve detras del objeto. Limpio.
 *   OPTICAL ENVIRONMENT  lo que el cristal refleja y refracta. Contrastado.
 *
 * Por que hacen falta las dos: three refracta el BACKBUFFER, no
 * `scene.environment`. Con un fondo visible oscuro la refraccion sale negra y
 * el cristal lee como cromo; con un fondo visible claro y plano sale lechoso.
 * La solucion es una unica esfera de fondo que cambia de textura segun el pase
 * de render:
 *
 *   pase de transmision -> studio HDR contrastado   (lo que el cristal refracta)
 *   pase visible        -> gradiente limpio         (lo que se ve en pantalla)
 *
 * Es el equivalente WebGL al truco de Light Path / Film Transparent de Cycles,
 * y es lo que permite tener fondo claro sin perder el cristal. El environment
 * optico existe porque el material lo necesita para leerse, no como decoracion.
 */

function toSpherical(v: any) {
  const l = Math.hypot(v[0], v[1], v[2]);
  const y = v[1] / l;
  return {
    theta: Math.acos(THREE.MathUtils.clamp(y, -1, 1)),
    phi: Math.atan2(v[2] / l, v[0] / l),
  };
}

function wrapPi(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Banco trasero rayado, generado desde los parametros del baseline. */
function buildRearStripeBank(spec: any) {
  const bands: any[] = [];
  for (let i = 0; i < spec.count; i++) {
    const phi = THREE.MathUtils.lerp(
      Math.PI * spec.phiFrom, Math.PI * spec.phiTo, i / (spec.count - 1)
    );
    const bright = i % 2 === 0;
    bands.push({
      role: 'rearStripe',
      dir: [Math.cos(phi), i % 2 ? spec.tiltOdd : spec.tiltEven, Math.sin(phi)],
      su: spec.su, sv: spec.sv, soft: spec.soft,
      color: [1.0, 1.0, 1.0],
      intensity: bright
        ? spec.brightBase + spec.brightAmp * Math.sin(i * spec.brightFreq)
        : spec.darkBase + spec.darkAmp * Math.cos(i * spec.darkFreq),
    });
  }
  return bands;
}

/**
 * Equirect HDR procedural. DataTexture float (no canvas 8-bit) para tener
 * valores reales por encima de 1.0: highlights que revientan de verdad y
 * alimentan el bloom.
 */
export function buildStudioEquirect({
  resolution = OPTICAL_STUDIO.resolution,
  contrast = OPTICAL_STUDIO.contrast,
  chroma = OPTICAL_STUDIO.chroma,
}: any = {}) {
  const width = resolution;
  const height = width / 2;
  const data = new Float32Array(width * height * 4);
  const fo = OPTICAL_STUDIO.falloff;

  const emitters = (OPTICAL_STUDIO.emitters as any[])
    .concat(buildRearStripeBank(OPTICAL_STUDIO.rearStripeBank))
    .map((e: any) => ({ ...e, ...toSpherical(e.dir), gain: e.intensity * contrast }))
    .concat((OPTICAL_STUDIO.chromaEmitters as any[])
      .map((e: any) => ({ ...e, ...toSpherical(e.dir), gain: e.intensity * contrast * chroma })));

  const floorLum = THREE.MathUtils.lerp(
    OPTICAL_STUDIO.floor.hi, OPTICAL_STUDIO.floor.lo,
    THREE.MathUtils.clamp(contrast, 0, 2) / 2
  );
  const tint = OPTICAL_STUDIO.floorTint;
  const ramp = OPTICAL_STUDIO.floorRamp;

  for (let y = 0; y < height; y++) {
    const theta = (y + 0.5) / height * Math.PI;
    const sinT = Math.max(Math.sin(theta), 1e-3);
    const up = Math.cos(theta) * 0.5 + 0.5;
    for (let x = 0; x < width; x++) {
      const phi = wrapPi((x + 0.5) / width * Math.PI * 2);

      let r = floorLum * (tint[0] + up * ramp[0]);
      let g = floorLum * (tint[1] + up * ramp[1]);
      let b = floorLum * (tint[2] + up * ramp[2]);

      for (let i = 0; i < emitters.length; i++) {
        const e = emitters[i];
        const dv = (theta - e.theta) / e.sv;
        if (Math.abs(dv) > 1) continue;
        const du = wrapPi(phi - e.phi) * sinT / e.su;
        const u = Math.hypot(du, dv);
        if (u > 1) continue;
        const edge = 1.0 - Math.pow(u, THREE.MathUtils.lerp(fo.hard, fo.softP, e.soft));
        const w = Math.pow(Math.max(edge, 0), THREE.MathUtils.lerp(fo.gHard, fo.gSoft, e.soft)) * e.gain;
        r += e.color[0] * w;
        g += e.color[1] * w;
        b += e.color[2] * w;
      }

      const o = (y * width + x) * 4;
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 1;
    }
  }

  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Copia del environment con rodilla suave, para la REFRACCION.
 *
 * Por que existe: los strips estrechos de alta energia (rim 13.0, key 7.0) estan
 * authored para leerse por REFLEXION, como streaks finos a angulo rasante. Con
 * CAM_Hero acercandose a 48.5 grados de fov, esos mismos strips caen dentro del
 * cono de REFRACCION de una cara ancha de hoja y se convierten en areas planas a
 * 7-13x por encima del blanco: clipping que ninguna exposicion recupera.
 *
 * La rodilla solo afecta a lo que el cristal ve POR DENTRO. El PMREM que alimenta
 * la reflexion sigue construyendose desde el HDR completo, asi que los streaks
 * especulares del look aprobado quedan intactos. Las bandas del banco trasero
 * (1.15-1.55) estan por debajo de la rodilla y pasan sin tocar: la dispersion no
 * pierde nada.
 */
function applyRefractionRolloff(source: any, { knee, max }: any) {
  const src = source.image.data;
  const out = new Float32Array(src.length);
  const span = max - knee;
  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = src[i + c];
      out[i + c] = v <= knee ? v : knee + span * (1 - Math.exp(-(v - knee) / span));
    }
    out[i + 3] = 1;
  }
  const texture = new THREE.DataTexture(
    out, source.image.width, source.image.height, THREE.RGBAFormat, THREE.FloatType
  );
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function gradientTexture(top: string, bottom: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

export class EnvironmentRuntime {
  declare renderer: any
  declare isVisiblePass: any
  declare showOpticalBackdrop: boolean
  declare equirect: any
  declare refractionEquirect: any
  declare pmrem: any
  declare pmremTarget: any
  declare resolution: number
  declare contrast: number
  declare chroma: number
  declare backgroundStyle: string
  declare visibleTexture: any
  declare backdropMaterial: any
  declare backdrop: any

  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {(rt: THREE.WebGLRenderTarget|null) => boolean} isVisiblePass
   *        Predicado que dice si el render target actual es el pase visible.
   *        Lo provee la experiencia, que es quien conoce el composer.
   */
  constructor(renderer: any, isVisiblePass: any) {
    this.renderer = renderer;
    this.isVisiblePass = isVisiblePass;
    this.showOpticalBackdrop = false;   // debug: ver lo que el cristal refracta

    this.equirect = null as any;     // HDR completo -> PMREM -> REFLEXION
    this.refractionEquirect = null as any;  // con rodilla -> backdrop -> REFRACCION
    this.pmrem = null as any;
    this.pmremTarget = null as any;
    this.resolution = OPTICAL_STUDIO.resolution;
    this.contrast = OPTICAL_STUDIO.contrast;
    this.chroma = OPTICAL_STUDIO.chroma;

    this.backgroundStyle = VISIBLE_BACKGROUND.default;
    this.visibleTexture = gradientTexture(...((VISIBLE_BACKGROUND.styles as any)[this.backgroundStyle] as [string, string]));

    const s = VISIBLE_BACKGROUND.sphere;
    this.backdropMaterial = new THREE.MeshBasicMaterial({
      map: this.visibleTexture, side: THREE.BackSide, depthWrite: false,
    });
    this.backdrop = new THREE.Mesh(
      new THREE.SphereGeometry(s.radius, s.widthSegments, s.heightSegments),
      this.backdropMaterial
    );
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = s.renderOrder;
    this.backdrop.name = 'ENV_Backdrop';

    this.backdrop.onBeforeRender = ((renderer: any) => {
      const visible = this.isVisiblePass(renderer.getRenderTarget());
      const wantOptical = !visible || this.showOpticalBackdrop;
      // En el pase de transmision va la copia con rodilla: es lo que el cristal
      // refracta. La reflexion no pasa por aqui, va por scene.environment.
      const next = wantOptical ? this.refractionEquirect : this.visibleTexture;
      // El tone mapping final lo aplica OutputPass: con EffectComposer todo se
      // renderiza a render target y three desactiva el tone mapping por
      // material. Aqui basta con cambiar el mapa.
      if (next && this.backdropMaterial.map !== next) this.backdropMaterial.map = next;
    }) as any;
  }

  /** Construye el equirect + PMREM y los cuelga de la escena. */
  build(scene: any, { resolution = this.resolution, contrast = this.contrast, chroma = this.chroma }: any = {}) {
    this.resolution = resolution;
    this.contrast = contrast;
    this.chroma = chroma;

    const previousEquirect = this.equirect;
    const previousRefraction = this.refractionEquirect;
    const previousPmrem = this.pmrem;
    const previousPmremTarget = this.pmremTarget;

    this.equirect = buildStudioEquirect({ resolution, contrast, chroma });
    this.refractionEquirect = REFRACTION_ROLLOFF.enabled
      ? applyRefractionRolloff(this.equirect, REFRACTION_ROLLOFF)
      : this.equirect;

    // La REFLEXION se prefiltra desde el HDR completo, sin rodilla.
    // FUGA CORREGIDA (V0.2.5): fromEquirectangular() devuelve un
    // WebGLRenderTarget, no una textura. Guardarse solo .texture dejaba el
    // render target (framebuffer + textura) huerfano en cada cambio de tier:
    // era exactamente +1 textura GPU por cambio, medido. generator.dispose()
    // NO lo libera; solo libera los recursos internos del generador.
    const generator = new THREE.PMREMGenerator(this.renderer);
    this.pmremTarget = generator.fromEquirectangular(this.equirect);
    this.pmrem = this.pmremTarget.texture;
    generator.dispose();

    scene.environment = this.pmrem;
    if (this.backdrop.parent !== scene) scene.add(this.backdrop);
    if (this.backdropMaterial.map === previousRefraction) {
      this.backdropMaterial.map = this.refractionEquirect;
    }

    if (previousRefraction && previousRefraction !== previousEquirect) previousRefraction.dispose();
    if (previousEquirect) previousEquirect.dispose();
    // Desechar el TARGET libera tambien su textura.
    if (previousPmremTarget) previousPmremTarget.dispose();
    else if (previousPmrem) previousPmrem.dispose();
    return this;
  }

  /** Cambia solo el fondo VISIBLE. No toca el environment optico. */
  setVisibleBackground(styleName: string) {
    const style = (VISIBLE_BACKGROUND.styles as any)[styleName];
    if (!style) return;
    const previous = this.visibleTexture;
    this.backgroundStyle = styleName;
    this.visibleTexture = gradientTexture(...(style as [string, string]));
    if (this.backdropMaterial.map === previous) this.backdropMaterial.map = this.visibleTexture;
    previous.dispose();
  }

  dispose() {
    this.backdrop.removeFromParent();
    this.backdrop.geometry.dispose();
    this.backdropMaterial.dispose();
    if (this.visibleTexture) this.visibleTexture.dispose();
    if (this.refractionEquirect && this.refractionEquirect !== this.equirect) {
      this.refractionEquirect.dispose();
    }
    if (this.equirect) this.equirect.dispose();
    if (this.pmremTarget) this.pmremTarget.dispose();
    else if (this.pmrem) this.pmrem.dispose();
    this.equirect = this.refractionEquirect = this.pmrem = this.visibleTexture = null;
    this.pmremTarget = null;
  }
}
