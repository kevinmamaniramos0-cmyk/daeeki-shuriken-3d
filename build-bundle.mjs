/**
 * BUILD DEL BUNDLE DE LA EXPERIENCIA — V0.1.4
 * ===========================================
 *
 * Empaqueta la experiencia aprobada + three 0.180.0 + los addons en un unico
 * modulo ESM autocontenido. Framer no resuelve nada de esto: solo lo importa
 * ya compilado.
 *
 * three NO se marca como external, a proposito. UNA sola copia de three
 * 0.180.0, compartida por GLTFLoader, el postprocessing y el runtime. Asi no
 * puede haber conflicto con el three que Framer resuelva por su cuenta.
 *
 * La entrada son los .tsx de _runtime-source/, que estan verificados
 * byte-identicos al snapshot aprobado tras borrar tipos. Se copian a un
 * directorio temporal dentro del snapshot para que la resolucion de node
 * encuentre SU node_modules/three (0.180.0 fijado), no otro.
 *
 *   node build-bundle.mjs
 */
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, statSync } from "node:fs";

const SNAPSHOT = "experience-src/glass-test";
const STAGING = `${SNAPSHOT}/_build-staging`;
const OUT = "dist/shuriken-experience.bundle.js";
const META = "dist/build-meta.json";

const threeVersion = JSON.parse(
  readFileSync(`${SNAPSHOT}/node_modules/three/package.json`, "utf8")
).version;
if (threeVersion !== "0.180.0") {
  throw new Error(`three fijado a 0.180.0, encontrado ${threeVersion}`);
}

rmSync(STAGING, { recursive: true, force: true });
mkdirSync(STAGING, { recursive: true });
cpSync("_runtime-source", STAGING, { recursive: true });
// El adapter de Framer no forma parte del bundle.
rmSync(`${STAGING}/ShurikenExperience.tsx`, { force: true });
mkdirSync("dist", { recursive: true });

const result = await build({
  entryPoints: [`${STAGING}/shuriken-runtime.tsx`],
  outfile: OUT,
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "none",
  metafile: true,
  // external: [] a proposito — three va DENTRO.
});

writeFileSync(META, JSON.stringify(result.metafile, null, 1));
rmSync(STAGING, { recursive: true, force: true });

// ----------------------------------------------------------- verificacion
const code = readFileSync(OUT, "utf8");
const inputs = Object.keys(result.metafile.inputs).map((p) => p.replace(/\\/g, "/"));

const threeCores = inputs.filter((p) => /node_modules\/three\/build\/three\.(module|core)\.js$/.test(p));
const addons = [
  "loaders/GLTFLoader.js",
  "controls/OrbitControls.js",
  "postprocessing/EffectComposer.js",
  "postprocessing/RenderPass.js",
  "postprocessing/UnrealBloomPass.js",
  "postprocessing/OutputPass.js",
];

// Un modulo ESM autocontenido no debe conservar NINGUN import externo.
const externalImports = [...code.matchAll(/\bimport\s*(?:[\w*{][^"']*?)?from\s*["']([^"']+)["']/g)]
  .map((m) => m[1])
  .concat([...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]))
  .concat([...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((m) => m[1]));

const checks = [
  ["three fijado en 0.180.0", threeVersion === "0.180.0", threeVersion],
  ["una sola copia de three (module+core)", threeCores.length === 2, threeCores.join(" | ")],
  ...addons.map((a) => [
    `addon incluido: ${a}`,
    inputs.some((p) => p.endsWith(`examples/jsm/${a}`)),
    inputs.find((p) => p.endsWith(`examples/jsm/${a}`)) ?? "AUSENTE",
  ]),
  ["exporta ShurikenExperience", /export\s*\{[^}]*\bas ShurikenExperience\b|export\s*\{[^}]*\bShurikenExperience\b/.test(code), ""],
  ["sin imports externos en el bundle", externalImports.length === 0, externalImports.join(", ") || "ninguno"],
];

let ok = true;
for (const [label, pass, detail] of checks) {
  if (!pass) ok = false;
  console.log(`${pass ? "OK  " : "FAIL"}  ${label}${detail ? `  ->  ${detail}` : ""}`);
}

console.log(`\nmodulos empaquetados: ${inputs.length}`);
console.log(`${OUT}  ${(statSync(OUT).size / 1024).toFixed(1)} kB`);
if (!ok) process.exit(1);
