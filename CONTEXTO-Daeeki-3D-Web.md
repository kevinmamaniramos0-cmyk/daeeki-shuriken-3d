# CONTEXTO — Daeeki 3D Web (modelos 3D + páginas)

> Documento de arranque del proyecto. El proyecto NO es un modelo concreto: es el
> método de Daeeki para crear **páginas web y experiencias 3D a medida para todo tipo
> de sitios** (clínicas, doctores, estética/belleza y cualquier cliente). El "Shuriken"
> fue el primer caso y sirve como **ejemplo de referencia** del flujo. Léelo para
> entender el método y poder repetirlo con cualquier modelo nuevo.

---

## 1. Qué es el proyecto

Producir, de forma repetible, **modelos 3D interactivos integrados en páginas de Framer**
para clientes. Cada entrega combina:

- un **modelo 3D** (geometría propia o generada con IA y limpiada en Blender),
- un **material + animación + environment** de calidad (hechos en código, no en el modelo),
- una **integración nativa en Framer** (scroll, pointer, responsive),
- **hospedaje** del motor para que Framer lo cargue.

El Shuriken de vidrio óptico fue el primer modelo con el que se afinó todo este flujo.
Lo que sigue es el **método**, aplicable a cualquier modelo (un frasco de cosmética, un
diente, un producto, un ícono de marca, etc.).

---

## 2. El pipeline reutilizable (el método)

```
1. MODELO       Modelador IA (Hyper3D/Rodin) o modelado propio
                        ↓
2. LIMPIEZA     Blender: corregir malla/polígonos, escala, pivote, UVs
                        ↓
3. EXPORT       GLB con cámaras + clips de animación (KHR_* extensions)
                        ↓
4. RUNTIME      Three.js: material (vidrio/metal/etc.), environment, dispersión,
                bloom, animación. AQUÍ vive el look, NO en el GLB.
                        ↓
5. PREBUNDLE    esbuild empaqueta runtime + Three.js 0.180.0 en UN solo .js
                (una sola copia de three)
                        ↓
6. HOSTING      El bundle se sube a un repo público de GitHub y lo sirve jsDelivr
                        ↓
7. FRAMER       Un Code Component carga el bundle por URL + elige el GLB
```

**Regla base:** Blender/GLB = QUÉ pasa (geometría, cámaras, movimiento).
Framer = CUÁNDO pasa (scroll, interacción). El **look vive en el código del runtime**.

---

## 3. Por qué esta arquitectura (decisiones ya validadas)

- **Prebundle obligatorio:** Framer no compila `three/addons/*`. Medido en el proyecto real.
  El bundle evita eso y garantiza **una sola copia de three** (si no, error "Multiple
  instances of Three.js"). El archivo único o importar three desde un CDN fallan o son frágiles.
- **El environment no cabe en el GLB:** lo que el cristal refracta/refleja se construye en
  código (dos texturas: una para la refracción, otra para el fondo visible).
- **Hosting por GitHub + jsDelivr:** gratis, con el tipo de contenido y CORS correctos para
  el `import()` del componente, y versionable.

Estas decisiones aplican a **cualquier** modelo, no solo al Shuriken.

---

## 4. Las 3 piezas que usa Framer (por modelo)

| Archivo | Qué es | Dónde va en Framer |
|---|---|---|
| `<modelo>-experience.bundle.js` | El motor: Three.js + addons + runtime, en un ESM | Hospedado en jsDelivr; su URL va en **Experience Bundle URL** |
| `<Modelo>_3d.tsx` | El adapter: no contiene Three.js, carga el bundle por URL | Code Component (Assets → Code → New Code File) |
| `<modelo>.glb` | Modelo + cámaras + clips de animación | Panel → GLB → **Choose File** |

En Framer: el canvas del editor solo muestra un placeholder (a propósito, para no abrir
WebGL pesado). El 3D real corre en **Preview** y en el sitio publicado.

---

## 5. Cómo hacer un MODELO NUEVO (receta repetible)

1. Genera/consigue el modelo, límpialo en Blender, exporta el GLB con sus cámaras y clips.
2. Parte del runtime del Shuriken como plantilla (`_runtime-source/`) y **ajusta el material**
   para el nuevo objeto (ver §6: los parámetros se tocan en el código, no en Framer).
3. Reconstruye el bundle: `npm run build`.
4. Sube el bundle a GitHub (repo nuevo por cliente/modelo, o una carpeta por modelo dentro
   de un repo "daeeki-3d-assets"). Copia el hash del commit.
5. En Framer: pega el componente, pon la URL de jsDelivr con ese hash, elige el GLB, Preview.

> Convención sugerida: un repo tipo `daeeki-3d-assets` con una carpeta por modelo
> (`/shuriken/`, `/frasco-serum/`, …), cada una con su `dist/*.bundle.js`. Así una sola
> cuenta de hosting sirve para todos los clientes.

---

## 6. La receta del look — ejemplo: vidrio óptico (Shuriken)

Cada modelo tiene su propio material. Este es el del Shuriken (`baseline`), como **ejemplo**
de qué parámetros se ajustan:

```
transmission 1.0 · ior 1.62 · dispersion 0.75 · thickness 0.85 · roughness 0.03
attenuationColor #fafcff · attenuationDistance 8.0 · envMapIntensity 1.3
dispersionGain 12 · bloom 0.18 · refraction rolloff knee 1.5 / max 2.8
```

Para otro objeto (un metal, un plástico, un líquido) se cambian estos valores en el código
fuente del runtime y se reconstruye el bundle. El panel de Framer no los expone a propósito:
el look se decide y se congela en código.

---

## 7. Cómo mantener el hosting en GitHub (paso a paso, sin ser experto)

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

## 8. Mapa de archivos (dónde está todo)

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

## 9. Lección aprendida (disciplina de respaldo)

Estos proyectos eran **sesiones locales de Claude Code**, no Proyectos de la cuenta.
Claude Code borra las transcripciones de más de 30 días al arrancar; por eso
"desaparecieron" tras meses. Ya está blindado: `cleanupPeriodDays: 3650` en
`C:\Users\USUARIO\.claude\settings.json`. Los modelos y el código nunca se borraron:
vivían en las carpetas de trabajo.

**Regla a futuro:** el contexto y las decisiones van a un **Proyecto de Claude** (vive en la
cuenta); el código y los bundles van a **GitHub**. No depender solo de sesiones locales.
