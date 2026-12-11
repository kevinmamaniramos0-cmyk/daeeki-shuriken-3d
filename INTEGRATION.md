# Shuriken 3D — Framer Single File v0.1.2

## EL ENTREGABLE

**`Shuriken_3d.tsx`** — un solo archivo. Nada más se pega en Framer.

```
1. Framer → Assets → Code → New Code File
2. Borra el contenido
3. Pega Shuriken_3d.tsx entero
4. Arrastra el componente a la página, en una sección con recorrido de scroll
5. Panel → ASSET → GLB → Choose File → shuriken.glb desde tu PC
6. Preview
```

Sin instalación, sin hosting, sin otros code files.

---

## Imports externos (los únicos)

```ts
import * as React from "react"
import { addPropertyControls, ControlType, RenderTarget } from "framer"
import * as THREE from "three"
import { GLTFLoader }      from "three/examples/jsm/loaders/GLTFLoader.js"
import { OrbitControls }   from "three/examples/jsm/controls/OrbitControls.js"
import { EffectComposer }  from "three/examples/jsm/postprocessing/EffectComposer.js"
import { RenderPass }      from "three/examples/jsm/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js"
import { OutputPass }      from "three/examples/jsm/postprocessing/OutputPass.js"
```

`examples/jsm` y no `addons`: `three/addons/*` es solo un alias del `exports` map del
paquete. `three/examples/jsm/*` es la ruta física real de los archivos, así que resuelve
en cualquier resolutor. Medido: jsDelivr da **404** en `addons/`, **200** en
`examples/jsm/`; esm.sh y unpkg sirven las dos. La ruta `examples/jsm` es estrictamente
más compatible y carga exactamente el mismo archivo.

---

## Panel

```
ASSET       GLB [Choose File]        (.glb / .gltf)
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

El look `production-01` está congelado: no se expone IOR, dispersion, thickness, bloom,
environment, refraction knee, iridescence, tone mapping ni exposure.

---

## Estructura interna de Shuriken_3d.tsx

| Sección | Contenido | Origen |
|---|---|---|
| 1/7 | `BASELINE` — production-01 | `baseline.js` |
| 2/7 | `DISPERSION PATCH` | `dispersion-patch.js` |
| 3/7 | `GLASS RUNTIME` | `glass-runtime.js` |
| 4/7 | `ENVIRONMENT RUNTIME` | `environment-runtime.js` |
| 5/7 | `ANIMATION RUNTIME` | `animation-runtime.js` |
| 6/7 | `SHURIKEN RUNTIME` (clase `ShurikenExperience`) | `shuriken-experience.js` |
| 7/7 | `FRAMER ADAPTER` (`Shuriken_3d`) | nuevo |

Las secciones 1-6 son el snapshot aprobado, empaquetado sin cambios de comportamiento.

---

## Regenerar el archivo

`_runtime-source/` contiene los 7 módulos por separado. **No se pegan en Framer**: son la
fuente desde la que se ensambla el archivo único.

```bash
node build-single-file.mjs
```

Borra los imports de cada módulo, quita los `export` internos, concatena en orden de
dependencia y comprueba que no queda ningún import local.

## Verificación local

`experience-dist/` y `serve-dist.mjs` son herramientas de validación, no del entregable.

```bash
node serve-dist.mjs
```

`http://localhost:5188/harness-single.html` monta el componente real dentro de
`React.StrictMode` y expone `window.__render`, `window.__unmount`, `window.__canvases`,
`window.__controlTypes` y `window.__api` (acceso directo a la clase embebida).
