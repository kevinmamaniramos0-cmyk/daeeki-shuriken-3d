# Daeeki — Shuriken 3D (Framer)

Experiencia 3D del **Shuriken Optical Glass** (baseline `shuriken-optical-glass-production-01`)
para integrar en Framer. Modelado en Blender → GLB → runtime Three.js prebundleado →
componente de Framer.

Este repo existe por una sola razón: **hospedar el bundle** para que Framer pueda
importarlo por URL (vía jsDelivr), y guardar el código fuente para poder regenerarlo.

---

## Las 3 piezas

| Archivo | Qué es | Dónde va |
|---|---|---|
| `dist/shuriken-experience.bundle.js` | El motor: Three.js 0.180.0 + addons + runtime (glass, environment, dispersión, animación), todo en un ESM con **una sola copia** de three | Se sirve por jsDelivr; su URL va en el panel del componente |
| `Shuriken_3d.tsx` | El adapter de Framer (V0.2.5): layout, scroll por sección, pointer, resize. No contiene Three.js | Code Component en Framer |
| `shuriken.glb` | El modelo + cámaras + clips de animación | Se elige en el panel con **Choose File** |

---

## Instalar en Framer

1. **URL del bundle** (jsDelivr, sirve `.js` con el tipo correcto y CORS abierto):

   ```
   https://cdn.jsdelivr.net/gh/<USUARIO>/<REPO>@<TAG>/dist/shuriken-experience.bundle.js
   ```

   Usa una **etiqueta de versión** (`@v1`, `@v2`…) o el hash del commit, no `@main`:
   jsDelivr cachea `@main` hasta ~12 h, y una etiqueta se actualiza al instante.

2. En Framer: Assets → Code → **New Code File** → pega todo `Shuriken_3d.tsx`.
3. Arrastra el componente a una **sección con recorrido de scroll**.
4. Panel → **ASSET → Experience Bundle URL** → pega la URL del paso 1.
5. Panel → **ASSET → GLB → Choose File** → `shuriken.glb`.
6. Preview (en el canvas del editor solo se ve un placeholder; el 3D corre en Preview/publicado).

El **Fallback Image** es opcional: una imagen de respaldo para dispositivos sin WebGL.

---

## Regenerar el bundle

Si cambias el material, el environment o la animación, edita `_runtime-source/*.tsx`
y reconstruye:

```bash
# 1. three 0.180.0 fijado (lo lee el build)
cd experience-src/glass-test && npm install && cd ../..
# 2. esbuild
npm install
# 3. build -> dist/shuriken-experience.bundle.js
npm run build
```

Luego: commit → push → crea una **nueva etiqueta** (`git tag v2 && git push --tags`)
→ actualiza la URL del componente en Framer con la nueva etiqueta.

El build falla a propósito si three no es 0.180.0, si hay más de una copia de three,
si falta algún addon, si queda algún import externo, o si no se exporta `ShurikenExperience`.

---

## El look está congelado

`production-01`: transmission 1.0 · ior 1.62 · dispersion 0.75 · thickness 0.85 ·
roughness 0.03 · envMapIntensity 1.3 · dispersionGain 12 · bloom 0.18.
El panel del componente **no** expone estos parámetros a propósito; para cambiarlos se
edita el código fuente y se reconstruye el bundle.

Ver `README-FRAMER.md` e `INTEGRATION.md` para el detalle de la arquitectura.
