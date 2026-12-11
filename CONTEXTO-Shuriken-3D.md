# CONTEXTO — Shuriken 3D (Daeeki)

> Documento de arranque del proyecto. Léelo primero para retomar el trabajo sin
> reconstruir contexto. Incluye: qué es, el estado actual, la receta del look,
> el mapa de archivos y cómo mantener el hosting en GitHub correctamente.

---

## 1. Qué es el proyecto

Una experiencia web 3D: un **shuriken de vidrio óptico iridiscente** que gira y
reacciona al scroll, integrada en el sitio de Framer **Daeeki Studio**.

El reparto de trabajo (importante entenderlo):

| Pieza | Quién la hace | Qué aporta |
|---|---|---|
| **Geometría** | Modelador IA (Hyper3D/Rodin) → Blender | La malla del shuriken. Blender solo **corrige polígonos/malla**, no el look. |
| **Material + environment + animación** | Runtime Three.js (código) | El vidrio, la refracción, la dispersión de color, el bloom y el movimiento. **Aquí está el look**, no en el modelo. |
| **Integración** | Componente de Framer | Layout, scroll de la sección, pointer, resize. |

Regla base: **Blender/GLB = QUÉ pasa. Framer = CUÁNDO pasa.** El look no vive en
el `.glb`; vive en el código del runtime.

---

## 2. Estado actual: V0.2.5 (funcionando en Framer)

El componente está instalado y corre en Preview/publicado. Versiones logradas:

- **V0.2.0** — Demand rendering: en reposo no consume GPU, solo redibuja cuando algo cambia.
- **V0.2.1** — Scroll relativo a la sección (no al scroll global de la página).
- **V0.2.2** — Pointer + grab (interacción con el mouse/touch).
- **V0.2.3** — Máquina de estados de playback (intro → loop).
- **V0.2.4** — Encuadre e interacción responsive.
- **V0.2.5** — Quality AUTO, fallback y movimiento reducido.

El look está **congelado** en el baseline `shuriken-optical-glass-production-01`.

---

## 3. La receta del look (production-01)

Guardada en `baseline.js` / `_runtime-source/baseline.tsx`. Parámetros exactos del vidrio:

```
transmission      1.0        ior               1.62
dispersion        0.75       thickness         0.85 (runtime)
roughness         0.03       attenuationColor  #fafcff
attenuationDist   8.0        envMapIntensity   1.3
dispersionGain    12         bloom.strength    0.18
refraction rolloff  knee 1.5 / max 2.8
```

- **Environment óptico** (`OPTICAL_STUDIO`): el rig de luces que el cristal refracta,
  separado del fondo visible (`VISIBLE_BACKGROUND`). Esto es lo que **no cabe en el GLB**
  y por eso vive en el código.
- Para cambiar el look se edita el código fuente y se **reconstruye el bundle** (ver §6).
  El panel de Framer NO expone estos parámetros a propósito.

---

## 4. Las 3 piezas que usa Framer

| Archivo | Qué es | Dónde va en Framer |
|---|---|---|
| `shuriken-experience.bundle.js` | El motor: Three.js 0.180.0 + addons + runtime, en un ESM con **una sola copia** de three | Hospedado en jsDelivr; su URL va en **Experience Bundle URL** |
| `Shuriken_3d.tsx` | El adapter (V0.2.5): no contiene Three.js, carga el bundle por URL | Code Component (Assets → Code → New Code File) |
| `shuriken.glb` | Modelo + cámaras + clips de animación | Panel → GLB → **Choose File** |

**Por qué prebundle:** Framer no compila `three/addons/*`. Medido en el proyecto real.
El bundle evita eso y además garantiza una sola copia de three (si no, da el error
"Multiple instances of Three.js"). El archivo único o importar three desde CDN fallan o
son frágiles. El prebundle es el enfoque correcto.

---

## 5. La URL del bundle (hosting)

El bundle vive en el repo público de GitHub y lo sirve jsDelivr. URL actual en Framer:

```
https://cdn.jsdelivr.net/gh/kevinmamaniramos0-cmyk/daeeki-shuriken-3d@7b970ed/dist/shuriken-experience.bundle.js
```

- `kevinmamaniramos0-cmyk/daeeki-shuriken-3d` → el repo.
- `@7b970ed` → el **commit** (hace la URL permanente y sin problemas de caché).
- jsDelivr sirve el `.js` con el tipo correcto y CORS abierto, que es lo que necesita
  el `import()` del componente.

---

## 6. Cómo mantenerlo con GitHub (paso a paso, sin ser experto)

**Repositorio:** https://github.com/kevinmamaniramos0-cmyk/daeeki-shuriken-3d (público)

### Si solo cambió el bundle (lo más común)

1. Regenera el bundle (si editaste el código fuente):
   ```bash
   cd experience-src/glass-test && npm install && cd ../..
   npm install
   npm run build        # genera dist/shuriken-experience.bundle.js
   ```
2. Sube el archivo nuevo a GitHub. Dos formas:
   - **Por la web (sin comandos):** en el repo → **Add file → Upload files** →
     arrastra el `dist/shuriken-experience.bundle.js` nuevo → **Commit changes**.
   - **Con Claude:** pídemelo; tu cuenta de GitHub ya está vinculada, así que puedo
     subirlo yo.
3. Copia el **nuevo hash del commit** (aparece en la página del repo, p.ej. `a1b2c3d`).
4. En Framer → panel del componente → **Experience Bundle URL** → cambia el hash viejo
   por el nuevo en la URL.

### URL "bonita" con versiones (opcional)

En GitHub → **Releases → Create a new release** → Tag `v2` → Publish. Entonces puedes
usar `@v2` en lugar del hash. Más legible, pero el hash funciona igual de bien.

> Nota de caché: NO uses `@main` en producción. jsDelivr cachea `@main` hasta ~12 h,
> así que un cambio no se vería al instante. El hash o la etiqueta se actualizan al momento.

---

## 7. Mapa de archivos (dónde está todo)

**Repo GitHub** (código + bundle hospedado):
```
daeeki-shuriken-3d/
├── dist/shuriken-experience.bundle.js   ← el motor que sirve jsDelivr
├── Shuriken_3d.tsx                       ← componente de Framer
├── shuriken.glb                          ← modelo
├── build-bundle.mjs                      ← regenerar el bundle
├── _runtime-source/*.tsx                 ← código fuente del bundle
└── experience-src/glass-test/            ← fuente + three 0.180.0 fijado
```

**En tu PC** (trabajo completo, intacto):
```
C:\Users\USUARIO\3D Blender\             ← pipeline Blender (golden-test-01..04), .blend, GLB
C:\Users\USUARIO\3D FRAMER\              ← glass-test (runtime JS) + bundle zip
C:\Users\USUARIO\Framer 3D integración\  ← integración final (Shuriken_3d.tsx, bundles, docs)
```
El modelo final aprobado: `3D Blender/golden-test-04/out/shuriken.glb` +
`golden-test-04/work/shuriken_master.blend`.

**Respaldo** (por si acaso): `D:\Claude respaldo\proyectos\` (copias sin node_modules) y
`D:\Claude respaldo\_recuperado\` (transcripciones de los chats recuperados).

---

## 8. Lección aprendida (por qué casi se pierde esto)

Estos proyectos eran **sesiones locales de Claude Code**, no Proyectos de la cuenta.
Claude Code borra las transcripciones de más de 30 días al arrancar. Por eso
"desaparecieron" tras meses sin usar. Ya está blindado: `cleanupPeriodDays: 3650` en
`C:\Users\USUARIO\.claude\settings.json`. Lo importante (modelos, código) nunca se borró;
vivía en las carpetas de trabajo.

**Regla a futuro:** el trabajo importante va a un **Proyecto de Claude** (vive en la cuenta)
y el código a **GitHub**. No dependas solo de sesiones locales.
