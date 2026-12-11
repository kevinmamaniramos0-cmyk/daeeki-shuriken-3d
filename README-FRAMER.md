# Shuriken 3D — Framer V0.1.4 (Prebundled Experience + Static File)

## Por qué esta arquitectura

Medido en tu proyecto real (Daeeki Studio), con Code Files creados de verdad:

| import | typecheck | build de Framer |
|---|---|---|
| `three` | PASS | **PASS** |
| `three/addons/*` | FAIL (TS2307) | **FAIL** |
| `three/examples/jsm/*` | PASS | **FAIL** |

Framer resuelve el core de three pero **no construye ningún addon**. Por eso el runtime
completo viaja prebundleado y Framer no resuelve nada de three.

```
FABLE / THREE.JS EXPERIENCE
        ↓  prebundle fuera de Framer (esbuild)
shuriken-experience.bundle.js      ← Static File en el hosting de Framer
        ↓  dynamic import por URL en runtime
Shuriken_3d.tsx                    ← Code Component: solo react + framer
```

---

## Los 2 archivos

| Archivo | Dónde va |
|---|---|
| `dist/shuriken-experience.bundle.js` | Static File de Framer, p.ej. `/assets/shuriken-experience.bundle.js` |
| `Shuriken_3d.tsx` | Code Component de Framer |

El GLB **no** va dentro del bundle. Se elige desde el panel con `ControlType.File`.

---

## Instalación

1. Sube `dist/shuriken-experience.bundle.js` como **Static File** en Framer.
   Copia la ruta que te dé (p.ej. `/assets/shuriken-experience.bundle.js`).
2. Assets → Code → New Code File → pega `Shuriken_3d.tsx`.
3. Arrastra el componente a una sección con recorrido de scroll.
4. Panel → **ASSET → Experience Bundle URL** → pega la ruta del paso 1.
5. Panel → **ASSET → GLB → Choose File** → `shuriken.glb` desde tu PC.
6. Preview.

Si algo falta, el componente lo dice en pantalla; nunca se queda en negro.

---

## Panel

```
ASSET       GLB                      [Choose File]  (.glb / .gltf)
            Experience Bundle URL    string, vacío por defecto
EXPERIENCE  Quality                  HIGH | MEDIUM | LOW
MOTION      Playback                 Scroll | Cinematic Hero | Static
            Scroll                   on/off
            Start                    0..1
            End                      0..1
            Static Progress          0..1
DEBUG       Debug                    on/off
```

`Start`/`End` remapean el progreso de scroll de la página al tramo donde ocurre
`MASTER_SCROLL`: `scroll <= Start → 0`, `scroll >= End → 1`, lineal entre medias.
Sin easing ni smoothing: el easing ya está authored dentro del clip.

El look `production-01` está congelado: no se expone IOR, dispersion, thickness, bloom,
environment, refraction knee, iridescence, tone mapping ni exposure.

---

## Estados de error

| Código | Cuándo | Mensaje |
|---|---|---|
| `CONFIGURATION_REQUIRED` | falta la URL del bundle | Assign Experience Bundle URL |
| `GLB_REQUIRED` | falta el GLB | Elige el GLB en el panel |
| `MODULE_IMPORT_FAILED` | el bundle no importa | + el error del navegador |
| `GLB_LOAD_FAILED` | el GLB no carga | + el error del loader |

En **canvas del editor** el componente muestra un placeholder y no arranca WebGL, para no
crear N instancias pesadas en cada re-render. En **Preview / publicado** corre el runtime real.

---

## Contrato del bundle

`shuriken-experience.bundle.js` es un módulo ESM que exporta **solo** `ShurikenExperience`.
La instancia conserva la API aprobada, sin cambios:

```
setProgress()  play()  pause()  resume()  reset()
resize()  setQuality()  useCamera()  start()  stop()  dispose()
```

Contiene, con **una sola copia** de three 0.180.0 compartida por todo:
three · GLTFLoader · OrbitControls · EffectComposer · RenderPass · UnrealBloomPass ·
OutputPass · dispersion patch · glass runtime · environment runtime · animation runtime ·
ShurikenRuntime.

three **no** está marcado como external, a propósito: así no puede haber conflicto de
versiones con el three que Framer resuelva por su cuenta.

---

## Regenerar el bundle

```bash
node build-bundle.mjs
```

Entrada: `_runtime-source/*.tsx`, verificados byte-idénticos al snapshot aprobado tras
borrar los tipos. El script falla si three no es 0.180.0, si hay más de una copia de three,
si falta algún addon, si el bundle conserva algún import externo o si no exporta
`ShurikenExperience`.

## Verificación local

```bash
node serve-dist.mjs
```

`http://localhost:5188/harness.html` monta el componente real dentro de `React.StrictMode`
cargando el bundle por dynamic import, y expone `window.__render`, `window.__unmount`,
`window.__canvases`, `window.__screen` y `window.__loadBundle`.

---

## Notas conocidas (preexistentes, no introducidas aquí)

- El environment mantiene dos texturas float grandes y cuesta ~900 ms construirlo al
  arrancar, una sola vez.
- `setQuality()` filtra **una textura GPU por cada cambio de tier**. Repetir el mismo tier
  no reconstruye nada y no filtra.
- `preserveDrawingBuffer: true` sigue activo.
- `stats.fps` mide el submit de CPU, no el frame rate real. No lo uses como métrica.
