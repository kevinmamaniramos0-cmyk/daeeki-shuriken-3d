# CONTEXTO — Daeeki 3D (modelos 3D animados para Framer)

> Documento de arranque del proyecto. El proyecto son los **modelos 3D animados e
> interactivos** que se integran en páginas de Framer. Las **páginas las hace Kevin en
> Framer** (eso NO es parte de este proyecto); aquí el entregable es el **modelo y su
> runtime interactivo**. Cada modelo puede animarse de varias maneras —hover, scroll,
> animación propia, estático— según el caso. El "Shuriken" fue el primer modelo y queda
> como **ejemplo de referencia** del método.

---

## 1. Qué es el proyecto

Producir, de forma repetible, **modelos 3D animados e interactivos** listos para que Kevin
los incruste en sus páginas de Framer. Cada entrega es:

- un **modelo 3D** (generado con IA y/o limpiado en Blender),
- su **material y look** (vidrio, metal, plástico… hecho en código, no en el modelo),
- su **animación/interacción** según el caso, y
- el **motor** empaquetado y hospedado para que Framer lo cargue.

No incluye diseñar la página: eso lo hace Kevin en Framer. El modelo se entrega como un
componente que él coloca donde quiera.

---

## 2. Formas de animar un modelo (según el caso)

El runtime soporta distintos modos de interacción; se elige el que pida cada proyecto:

- **Scroll** — el progreso de la animación se liga al scroll de la sección donde está.
- **Animación propia / cinematográfica** — el modelo se anima solo (intro, loop, hero).
- **Hover / pointer** — reacciona al mouse o al touch (giro, inclinación, grab).
- **Estático** — pose fija, sin movimiento.
- Combinaciones y "demand rendering": en reposo no consume GPU, solo redibuja al cambiar algo.

En el adapter de Framer esto se controla con el campo **Playback** (Scroll / Cinematic Hero /
Static) y los toggles de scroll/pointer. El tipo de animación **depende del caso** y del
cliente.

---

## 3. El pipeline reutilizable (el método)

```
1. MODELO       Modelador IA (Hyper3D/Rodin) o modelado propio
                        ↓
2. LIMPIEZA     Blender: corregir malla/polígonos, escala, pivote, UVs
                        ↓
3. EXPORT       GLB con cámaras + clips de animación (KHR_* extensions)
                        ↓
4. RUNTIME      Three.js: material (look), environment, animación/interacción.
                AQUÍ vive el look y el comportamiento, NO en el GLB.
                        ↓
5. PREBUNDLE    esbuild empaqueta runtime + Three.js 0.180.0 en UN solo .js
                (una sola copia de three)
                        ↓
6. HOSTING      El bundle se sube a un repo público de GitHub y lo sirve jsDelivr
                        ↓
7. FRAMER       Kevin coloca el Code Component en su página + elige el GLB + el modo
```

**Regla base:** Blender/GLB = QUÉ pasa (geometría, cámaras, movimiento).
El runtime = el look y CÓMO reacciona. Framer = dónde se coloca y CUÁNDO pasa (scroll de la
sección). El look y la animación **viven en el código**, no en el GLB.

---

## 4. Por qué esta arquitectura (decisiones ya validadas)

- **Prebundle obligatorio:** Framer no compila `three/addons/*`. El bundle lo evita y
  garantiza **una sola copia de three** (si no, error "Multiple instances of Three.js").
- **El environment no cabe en el GLB:** lo que el material refracta/refleja se construye en
  código.
- **Hosting por GitHub + jsDelivr:** gratis, con el tipo de contenido y CORS correctos para
  el `import()` del componente, y versionable.

Aplican a **cualquier** modelo, no solo al Shuriken.

---

## 5. Las 3 piezas que usa Framer (por modelo)

| Archivo | Qué es | Dónde va en Framer |
|---|---|---|
| `<modelo>-experience.bundle.js` | El motor: Three.js + addons + runtime, en un ESM | Hospedado en jsDelivr; su URL va en **Experience Bundle URL** |
| `<Modelo>_3d.tsx` | El adapter: no contiene Three.js, carga el bundle por URL | Code Component (Assets → Code → New Code File) |
| `<modelo>.glb` | Modelo + cámaras + clips de animación | Panel → GLB → **Choose File** |

En el canvas del editor solo se ve un placeholder (a propósito). El 3D real corre en
**Preview** y en el sitio publicado.

---

## 6. Cómo hacer un MODELO NUEVO (receta repetible)

1. Genera/consigue el modelo, límpialo en Blender, exporta el GLB con cámaras y clips.
2. Parte del runtime del Shuriken como plantilla (`_runtime-source/`) y ajusta **material**
   e **interacción** para el nuevo objeto y el caso (scroll, hover, animación…).
3. Reconstruye el bundle: `npm run build`.
4. Sube el bundle a GitHub (una carpeta por modelo dentro de un repo `daeeki-3d-assets`, o un
   repo por cliente). Copia el hash del commit.
5. Kevin coloca el componente en su página de Framer, pega la URL de jsDelivr con ese hash,
   elige el GLB y el modo de Playback, Preview.

> Convención sugerida: un repo `daeeki-3d-assets` con una carpeta por modelo
> (`/shuriken/`, `/frasco-serum/`, …), cada una con su `dist/*.bundle.js`. Un solo hosting
> para todos los clientes.

---

## 7. La receta del look — ejemplo: vidrio óptico (Shuriken)

Cada modelo tiene su propio material. El del Shuriken (`baseline`), como **ejemplo** de qué
se ajusta:

```
transmission 1.0 · ior 1.62 · dispersion 0.75 · thickness 0.85 · roughness 0.03
attenuationColor #fafcff · attenuationDistance 8.0 · envMapIntensity 1.3
dispersionGain 12 · bloom 0.18 · refraction rolloff knee 1.5 / max 2.8
```

Para otro objeto (metal, plástico, líquido) se cambian estos valores en el código del
runtime y se reconstruye el bundle. El panel de Framer no los expone: el look se decide y se
congela en código.

---

## 8. Cómo mantener el hosting en GitHub (paso a paso, sin ser experto)

**Repo del primer modelo:** https://github.com/kevinmamaniramos0-cmyk/daeeki-shuriken-3d (público)
**URL del bundle del Shuriken en Framer:**
```
https://cdn.jsdelivr.net/gh/kevinmamaniramos0-cmyk/daeeki-shuriken-3d@7b970ed/dist/shuriken-experience.bundle.js
```

### Actualizar un bundle
1. Regenera el bundle si editaste el código:
   ```bash
   cd experience-src/glass-test && npm install && cd ../..
   npm install
   npm run build
   ```
2. Súbelo a GitHub. Dos formas:
   - **Web (sin comandos):** repo → **Add file → Upload files** → arrastra el `.js` nuevo → **Commit changes**.
   - **Con Claude:** pídemelo; tu cuenta de GitHub ya está vinculada y lo subo yo.
3. Copia el **nuevo hash del commit** (p.ej. `a1b2c3d`).
4. En Framer → **Experience Bundle URL** → cambia el hash viejo por el nuevo.

> Caché: NO uses `@main` en producción (jsDelivr lo cachea ~12 h). Usa el **hash** o una
> **etiqueta/Release** (`@v2`), que se actualizan al instante.

---

## 9. Mapa de archivos (dónde está todo)

**En tu PC** (trabajo completo, intacto):
```
C:\Users\USUARIO\3D Blender\             ← pipeline Blender (golden-test-01..04), .blend, GLB
C:\Users\USUARIO\3D FRAMER\              ← glass-test (runtime JS) + bundle
C:\Users\USUARIO\Framer 3D integración\  ← integración final (adapter, bundles, docs)
```
**Repo GitHub:** el bundle hospedado + el código fuente + `build-bundle.mjs`.
**Respaldo:** `D:\Claude respaldo\proyectos\` (copias) y `D:\Claude respaldo\_recuperado\`
(transcripciones de los chats recuperados).

---

## 10. Lección aprendida (disciplina de respaldo)

Estos proyectos eran **sesiones locales de Claude Code**, no Proyectos de la cuenta.
Claude Code borra las transcripciones de más de 30 días al arrancar; por eso
"desaparecieron" tras meses. Ya está blindado: `cleanupPeriodDays: 3650` en
`C:\Users\USUARIO\.claude\settings.json`. Los modelos y el código nunca se borraron:
vivían en las carpetas de trabajo.

**Regla a futuro:** el contexto va a un **Proyecto de Claude**; el código y los bundles van a
**GitHub**. No depender solo de sesiones locales.
