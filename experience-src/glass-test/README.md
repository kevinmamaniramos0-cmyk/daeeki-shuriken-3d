# Shuriken — Fable Three.js Experience

Snapshot reproducible de la experiencia Three.js aprobada.

**Baseline activo:** `shuriken-optical-glass-production-01`
(deriva de `shuriken-optical-glass-baseline-01`, que se conserva en `src/baseline.js` para poder comparar).

El look, `MASTER_SCROLL`, `CINEMATIC_HERO` y la API pública son exactamente los aprobados.
No hay integración con Framer en este paquete.

---

## Cómo ejecutarlo

`node_modules/` viene incluido en el paquete, así que no hace falta instalar nada:

```bash
npm start
```

Abre `http://localhost:5177`.

Si prefieres reinstalar desde cero (o borraste `node_modules/`), el lockfile fija la
versión exacta:

```bash
npm ci
```

`server.mjs` es un servidor estático mínimo de Node (sin bundler, sin build step). Sirve
la carpeta del proyecto tal cual, incluido `node_modules/three`, que el navegador resuelve
mediante el `importmap` declarado en `index.html`. No hace falta Vite ni webpack.

Requiere Node 18 o superior (usa ESM y `node:` imports).

---

## Entrypoint

| Capa | Archivo |
|---|---|
| HTML | `index.html` — importmap + contenedor `#app` + HUD |
| Bootstrap | `src/main.js` — crea la experiencia y monta la UI de debug |
| Clase principal | `src/shuriken-experience.js` — `ShurikenExperience` |

`src/main.js` es **solo** bootstrap y UI de depuración. Se puede borrar entero sin afectar
a `ShurikenExperience`; es el archivo que reemplazarás por el wrapper de Framer.

Uso mínimo sin la UI de debug:

```js
import { ShurikenExperience } from './src/shuriken-experience.js';

const experience = await ShurikenExperience.create({
  container: document.getElementById('app'),
  glbUrl: '/assets/shuriken.glb',
  width: window.innerWidth,
  height: window.innerHeight,
});

experience.setProgress(0.42);
```

---

## Archivos principales

| Archivo | Responsabilidad |
|---|---|
| `src/baseline.js` | Valores congelados del look. **Único** sitio con números. Sin lógica. |
| `src/dispersion-patch.js` | Parche encapsulado del shader de transmisión de three. Refcount, reversible, opt-in por material. |
| `src/glass-runtime.js` | Preset `OPTICAL_IRIDESCENT_GLASS` aplicado sobre los materiales que vienen del GLB. |
| `src/environment-runtime.js` | Environment óptico HDR, copia con rodilla para refracción, fondo visible y backdrop dual. |
| `src/animation-runtime.js` | `AnimationMixer`: modo scrub y modo playback sobre los clips del GLB. |
| `src/shuriken-experience.js` | Orquestador: carga del GLB, cámaras, render loop, API pública. |
| `src/main.js` | Bootstrap + UI de debug (lil-gui) + HUD. Prescindible. |
| `server.mjs` | Servidor estático. Incluye un endpoint `POST /save/<nombre>` usado por el harness de captura. |
| `assets/shuriken.glb` | El GLB de producción, sin modificar. |

**Nota sobre la ruta del GLB:** el archivo vive en `assets/shuriken.glb`, que es la ruta que
el código referencia (`glbUrl` por defecto). No se movió a la raíz para no tener que
modificar código en un snapshot que debe reproducir el estado aprobado.

---

## API pública de `ShurikenExperience`

Creación: `await ShurikenExperience.create({ container, glbUrl, quality, width, height })`

| Método | Descripción |
|---|---|
| `setProgress(0..1)` | Scrub externo de `MASTER_SCROLL`. Mapea a tiempo de clip absoluto. Sin smoothing: progreso directo. Correcto en cualquier orden y hacia atrás. Entra en modo scrub si no lo estaba. |
| `play(name, { loop, timeScale })` | Reproducción temporal normal. Por defecto `CINEMATIC_HERO`. Modo distinto del scrub, nunca se mezclan. |
| `pause()` | Pausa el clip en reproducción. |
| `resume()` | Reanuda la reproducción. |
| `reset()` | Vuelve a scrub 0 + cámara de producción. |
| `setPointer(x, y)` | Guarda el puntero normalizado (−1..1). **Todavía no conectado a nada visual.** |
| `resize(width, height)` | Ajusta renderer, composer, bloom y el aspect de todas las cámaras. |
| `setQuality('HIGH' \| 'MEDIUM' \| 'LOW')` | DPR, `transmissionResolutionScale`, resolución del environment y bloom. |
| `useCamera('CAM_Hero' \| 'CAM_Front' \| 'DEBUG')` | Selección de cámara. Los orbit controls solo se activan con `DEBUG`. |
| `start()` / `stop()` | Arranca y detiene el render loop. |
| `renderOnce()` | Render síncrono determinista (captura, medición). |
| `dispose()` | Teardown completo, incluida la reversión del parche de shader. |
| `stats` *(getter)* | Telemetría: baseline, calidad, DPR, draw calls, triángulos, modo, progreso, estado del parche. |
| `report` *(getter)* | Contraste GLB vs runtime y verificación de duraciones de los clips. |

### Cámaras

- **PRODUCTION:** `CAM_Hero` y `CAM_Front`, authored en Blender y cargadas del GLB. `MASTER_SCROLL` anima `CAM_Hero`. Es la autoridad visual.
- **DEBUG:** cámara orbital de inspección, no forma parte de la cinematografía.

### Animaciones

Las dos vienen del GLB y se evalúan con `AnimationMixer`. No hay transforms reconstruidos a mano.

| Clip | Duración | Modo |
|---|---|---|
| `MASTER_SCROLL` | 1.000 s | scrub externo vía `setProgress()` |
| `CINEMATIC_HERO` | 8.000 s | reproducción temporal normal |

---

## Dependencias

| Paquete | Versión | Uso |
|---|---|---|
| `three` | **0.180.0** (fijada, sin `^`) | Core + addons |

Addons usados, todos desde `three/examples/jsm/` (incluidos en el paquete `three`, sin
dependencias extra):

- `loaders/GLTFLoader.js`
- `controls/OrbitControls.js`
- `postprocessing/EffectComposer.js`
- `postprocessing/RenderPass.js`
- `postprocessing/UnrealBloomPass.js`
- `postprocessing/OutputPass.js`
- `libs/lil-gui.module.min.js` *(solo la UI de debug de `main.js`)*

No hay más dependencias en tiempo de ejecución.

> La versión está fijada a `0.180.0` a propósito. `src/dispersion-patch.js` sustituye una
> línea concreta del `ShaderChunk` de transmisión de three. El parche verifica que la línea
> existe y, si three la cambia en una versión futura, avisa por consola y se desactiva sin
> romper nada — pero el efecto de dispersión se perdería. Revísalo en cada upgrade.

---

## Notas conocidas

- El environment mantiene **dos** texturas float equirect de 32 MB (HDR completa para la
  reflexión + copia con rodilla para la refracción). No se ha optimizado, por indicación
  expresa. La HDR completa podría liberarse tras generar el PMREM.
- Construir el environment cuesta ~900 ms al arrancar (una sola vez).
- `preserveDrawingBuffer: true` sigue activo porque el harness de captura lo necesita.
- `setPointer()` existe pero no tiene efecto visual todavía.
