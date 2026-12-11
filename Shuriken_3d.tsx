import * as React from "react"
import { addPropertyControls, ControlType, RenderTarget } from "framer"

/**
 * SHURIKEN 3D — FRAMER ADAPTER v0.2.5
 * ===================================
 *
 * ADAPTER, NO ENGINE. Y TAMPOCO CONTIENE THREE.
 *
 * Framer no resuelve three, ni GLTFLoader, ni el postprocessing: esos imports
 * fallan en el bundler de Framer (medido en el proyecto real). Todo el runtime
 * viaja dentro de shuriken-experience.bundle.js, un modulo ESM ya compilado con
 * UNA sola copia de three 0.180.0 dentro, que este componente carga en runtime
 * desde una URL. Framer nunca analiza sus dependencias porque no tiene.
 *
 *   BLENDER / GLB      geometria · CAM_Hero · CAM_Front · MASTER_SCROLL ·
 *                      CINEMATIC_HERO · material baseline
 *   BUNDLE             glass · environment optico · refraction rolloff · bloom ·
 *                      ACES · AnimationMixer · quality tiers · render loop
 *   FRAMER (aqui)      layout · scroll real · progress normalizado · resize ·
 *                      lifecycle de React
 *
 * REGLA: Blender/Fable = WHAT HAPPENS. Framer = WHEN IT HAPPENS.
 *
 * V0.2.0: el runtime dibuja POR DEMANDA. En reposo no consume GPU: solo se
 * dibuja cuando algo invalida la escena (scroll, resize, quality, camara) y
 * como mucho una vez por frame del navegador. CINEMATIC_HERO conmuta a modo
 * continuo solo mientras dura, y vuelve solo a demanda al terminar. El adapter
 * no cambia de forma: sigue llamando a setProgress y es el runtime quien
 * coalesce los renders redundantes.
 *
 * V0.2.1: el progreso ya no viene del scroll global de la pagina, sino del
 * recorrido de LA SECCION que contiene al componente. Colocarlo mas arriba o
 * mas abajo en la pagina ya no cambia la animacion. Toda esa logica vive aqui,
 * en el adapter: el bundle sigue recibiendo solo setProgress(0..1) y no sabe
 * nada de secciones, sticky ni coordenadas de pagina.
 *
 * V0.2.2: pointer y grab. El adapter solo CAPTURA y NORMALIZA (-1..1 sobre el
 * rect real del componente) y se lo pasa al bundle; toda la composicion 3D, el
 * suavizado y el rig de interaccion viven en el runtime. En touch el hover se
 * desactiva solo y el arrastre vertical se cede a la pagina para no romper su
 * scroll.
 *
 * V0.2.3: maquina de estados de playback en el runtime (IDLE / INTRO / LOOP /
 * SCROLL / CINEMATIC / PAUSED / STATIC), con una sola autoridad. El adapter
 * solo elige el modo inicial y los nombres de clip; el encadenado intro->loop
 * y la conmutacion demand/continuous viven en el bundle. El scroll siempre
 * toma el control en cuanto llega un setProgress.
 *
 * V0.2.4: encuadre responsive. El runtime aplica el offset en un rig POR
 * ENCIMA de CAM_Hero, asi que Blender sigue siendo la autoridad de la camara.
 * El adapter solo decide el perfil (por ancho real del componente) y detecta
 * la capacidad de puntero con media queries, no por ancho.
 *
 * V0.2.5: quality AUTO, fallback y movimiento reducido. El adapter decide si
 * arrancar WebGL (disponibilidad, tier FALLBACK, contexto perdido) y muestra
 * el poster; el runtime resuelve el tier AUTO con sus propias capacidades.
 * Nunca hay pantalla negra: si algo falla, poster; si no hay poster, aviso.
 *
 * Baseline congelado: shuriken-optical-glass-production-01.
 *
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 1200
 * @framerIntrinsicHeight 800
 */

// ---------------------------------------------------------------------------
// CONTRATO DEL BUNDLE
// ---------------------------------------------------------------------------
// Superficie publica aprobada. El adapter no usa nada mas.

type QualityLevel = "AUTO" | "HIGH" | "MEDIUM" | "LOW" | "FALLBACK"
type ReducedMotionMode = "Respect" | "Ignore"
type PlaybackMode =
    | "Scroll"
    | "IntroLoop"
    | "Loop"
    | "Cinematic Hero"
    | "Static"

interface ExperienceStats {
    baselineId: string
    quality: string
    pixelRatio: number
    size: number[]
    width: number
    height: number
    bloom: boolean
    drawCalls: number
    triangles: number
    textures: number
    camera: string | null
    mode: string | null
    clip: string | null
    progress: number
    clipTime: number
    // V0.2.0 — planificacion de frames
    renderMode: string
    isRunning: boolean
    isDocumentVisible: boolean
    isPlaying: boolean
    renderCount: number
    invalidateCount: number
    lastProgress: number
    pointer: number[]
    grab: number[]
    dragging: boolean
    interactionSettled: boolean
    interactionYawDeg: number
    interactionPitchDeg: number
    // V0.2.3 — maquina de estados
    playbackState: string
    introClip: string | null
    loopClip: string | null
    reducedMotion: boolean
    clipNames: string[]
    // V0.2.4 — encuadre responsive
    responsiveMode: string
    responsiveProfile: string
    aspect: number
    distanceMultiplier: number
    fovOffset: number
    cameraOffset: number[]
    effectivePointerScale: number
    effectiveGrabScale: number
    // V0.2.5 — calidad y salud del contexto
    requestedQuality: string
    effectiveQuality: string
    effectiveDpr: number
    framebuffer: number[]
    webglAvailable: boolean
    contextLost: boolean
    autoSignals: Record<string, unknown>
    /** Submit en CPU alrededor de composer.render(). NO es FPS ni tiempo de GPU. */
    cpuSubmitMs: number
}

interface ExperienceInstance {
    setProgress(value: number): unknown
    play(name?: string, options?: { loop?: boolean; timeScale?: number }): unknown
    pause(): unknown
    resume(): unknown
    reset(): unknown
    resize(width: number, height: number): unknown
    setQuality(level: string): unknown
    useCamera(name: string): unknown
    start(): unknown
    stop(): unknown
    dispose(): void
    /** V0.2.0/V0.2.2. Opcionales: el adapter tolera bundles anteriores. */
    invalidate?(): unknown
    setRenderMode?(mode: "demand" | "continuous"): unknown
    setPointer?(x: number, y: number): unknown
    setGrab?(x: number, y: number, dragging: boolean): unknown
    setViewportProfile?(mode: string): unknown
    setReducedMotion?(active: boolean): unknown
    playSequence?(options: { intro?: string | null; loop?: string | null }): unknown
    playMotion?(): unknown
    stopLoop?(): unknown
    setInteractionConfig?(config: {
        pointer?: boolean
        grab?: boolean
        pointerStrength?: number
        grabStrength?: number
        returnOnRelease?: boolean
    }): unknown
    readonly stats: ExperienceStats
}

interface ExperienceModule {
    ShurikenExperience: {
        create(options: {
            container: HTMLElement
            glbUrl: string
            quality?: string
            width?: number
            height?: number
            onContextLost?: (reason: string) => void
        }): Promise<ExperienceInstance>
        isWebGLAvailable?(): boolean
    }
}

// ---------------------------------------------------------------------------
// CARGA DEL BUNDLE
// ---------------------------------------------------------------------------
// Una promesa por URL, cacheada a nivel de modulo: remount, Strict Mode o
// varias instancias comparten el mismo modulo. Una sola copia de three viva.

const moduleCache = new Map<string, Promise<ExperienceModule>>()

function loadExperienceModule(url: string): Promise<ExperienceModule> {
    let pending = moduleCache.get(url)
    if (!pending) {
        // URL en variable: el bundler de Framer no puede analizarla, asi que la
        // deja como import dinamico de runtime. Es justo lo que queremos.
        pending = import(
            /* webpackIgnore: true */ /* @vite-ignore */ url
        ) as Promise<ExperienceModule>
        moduleCache.set(url, pending)
    }
    return pending
}

// Contador de instancias vivas: deteccion de fugas en el HUD debug.
let liveInstances = 0

// Instancias ya destruidas.
//
// React ejecuta TODOS los cleanups de un commit y despues TODOS los efectos.
// El `setExperience(null)` del cleanup no se aplica hasta el siguiente render,
// asi que en ese mismo commit los efectos de quality y playback se volverian a
// ejecutar con la instancia ANTERIOR, ya destruida. Se marca antes de destruir
// y todos los efectos lo comprueban.
const disposedInstances = new WeakSet<object>()
function isAlive<T extends object>(instance: T | null): instance is T {
    return instance !== null && !disposedInstances.has(instance)
}

/**
 * Limpieza de emergencia del contenedor.
 *
 * create() construye el renderer y engancha el canvas ANTES de cargar el GLB.
 * Si el GLB falla, la promesa rechaza y la instancia nunca llega hasta aqui:
 * no hay nada a lo que llamarle dispose(), y el canvas se queda huerfano con su
 * contexto WebGL vivo. El navegador limita los contextos por pagina, asi que
 * reintentar con un GLB malo los agotaria. Aqui se pierde el contexto a mano y
 * se saca el canvas del DOM.
 */
function hardResetMount(mount: HTMLElement): void {
    for (const canvas of Array.from(mount.querySelectorAll("canvas"))) {
        const gl = (canvas.getContext("webgl2") ??
            canvas.getContext("webgl")) as WebGLRenderingContext | null
        const lose = gl?.getExtension("WEBGL_lose_context")
        if (lose) lose.loseContext()
        canvas.remove()
    }
}

// ---------------------------------------------------------------------------
// ESTADOS DE ERROR
// ---------------------------------------------------------------------------
// Nunca una pantalla negra silenciosa.

type ErrorCode =
    | "CONFIGURATION_REQUIRED"
    | "MODULE_IMPORT_FAILED"
    | "GLB_REQUIRED"
    | "GLB_LOAD_FAILED"
    | "WEBGL_UNAVAILABLE"
    | "WEBGL_CONTEXT_LOST"
    | "QUALITY_FALLBACK"

interface ExperienceError {
    code: ErrorCode
    detail?: string
}

const ERROR_TEXT: Record<ErrorCode, string> = {
    CONFIGURATION_REQUIRED: "Assign Experience Bundle URL",
    MODULE_IMPORT_FAILED: "No se pudo importar el bundle de la experiencia.",
    GLB_REQUIRED: "Elige el GLB en el panel: ASSET > GLB.",
    GLB_LOAD_FAILED: "No se pudo cargar el GLB.",
    WEBGL_UNAVAILABLE: "Este navegador no puede iniciar WebGL.",
    WEBGL_CONTEXT_LOST: "El contexto WebGL se perdio y no pudo restaurarse.",
    QUALITY_FALLBACK: "Modo Fallback: la experiencia 3D esta desactivada.",
}

/** Probe barato: evita descargar 800 kB de bundle si no hay WebGL. */
function browserHasWebGL(): boolean {
    if (typeof document === "undefined") return false
    try {
        const canvas = document.createElement("canvas")
        return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"))
    } catch (error) {
        return false
    }
}

function systemPrefersReducedMotion(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) return false
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

// ---------------------------------------------------------------------------
// SCROLL SOURCE — UNA SOLA FUENTE DE VERDAD
// ---------------------------------------------------------------------------
// Se lee la posicion real del scroll. Ni spring, ni damping, ni lerp, ni RAF
// propio, ni un segundo motor de smooth scroll. Si la pagina usa smooth scroll,
// ese sistema mueve scrollTop y esta funcion lee exactamente ese valor: no hay
// doble suavizado posible.
//
// Este factory es el UNICO punto de intercambio si en el futuro hay que
// consumir el progress de un provider externo en vez del DOM.

type FramingMode = "Auto" | "Desktop" | "Tablet" | "Mobile"

type ScrollMode = "SECTION" | "PAGE"

interface ScrollMetrics {
    mode: ScrollMode
    /** Como se eligio el elemento que gobierna el recorrido. */
    resolvedBy: string
    trackTag: string
    sectionTop: number
    sectionHeight: number
    viewportHeight: number
    travel: number
    raw: number
    warning: string | null
}

interface ScrollSource {
    /** 0..1 crudo, sin remapear. */
    read(): number
    /** Relee el layout. Caro: solo en resize o cambio de layout. */
    measure(): void
    metrics(): ScrollMetrics
    subscribe(callback: () => void): () => void
}

function findScrollableAncestor(element: HTMLElement): HTMLElement | null {
    let node = element.parentElement
    while (node && node !== document.body && node !== document.documentElement) {
        const overflowY = getComputedStyle(node).overflowY
        if (
            (overflowY === "auto" || overflowY === "scroll") &&
            node.scrollHeight - node.clientHeight > 1
        ) {
            return node
        }
        node = node.parentElement
    }
    return null
}

/**
 * Elige el elemento cuyo recorrido gobierna la animacion.
 *
 * Sin querySelector, sin nombres ni clases generadas por Framer: solo
 * estructura y layout real.
 *
 *   1. Si hay un ancestro sticky/fixed (el wrapper pineado), el recorrido lo
 *      define SU PADRE: la seccion alta que hace de rail.
 *   2. Si no, el primer ancestro mas alto que el viewport.
 *   3. Si no, el propio componente: sigue habiendo progreso local (su paso por
 *      el viewport), nunca una pantalla negra.
 */
function resolveScrollTrack(
    element: HTMLElement,
    viewportHeight: number
): { track: HTMLElement; resolvedBy: string; warning: string | null } {
    let sticky: HTMLElement | null = null
    let tall: HTMLElement | null = null
    let node = element.parentElement
    let depth = 0

    while (
        node &&
        node !== document.body &&
        node !== document.documentElement &&
        depth < 40
    ) {
        const position = getComputedStyle(node).position
        if (!sticky && (position === "sticky" || position === "fixed")) sticky = node
        if (!tall && node.offsetHeight > viewportHeight * 1.05) tall = node
        node = node.parentElement
        depth++
    }

    if (sticky && sticky.parentElement) {
        return {
            track: sticky.parentElement,
            resolvedBy: "padre del wrapper sticky",
            warning: null,
        }
    }
    if (tall) {
        return {
            track: tall,
            resolvedBy: "ancestro mas alto que el viewport",
            warning: null,
        }
    }
    return {
        track: element,
        resolvedBy: "el propio componente",
        warning:
            "Sin seccion con recorrido: ningun ancestro es sticky ni mas alto que el viewport. " +
            "Da la seccion mas altura (p. ej. 300vh) para tener scrub.",
    }
}

/**
 * SECTION — progreso relativo a la seccion, no a la pagina.
 *
 * Las metricas de layout se CACHEAN: durante el scroll no se lee layout, solo
 * se resta el offset de scroll actual. Se releen en resize y cuando cambia el
 * tamano de la seccion o del documento (contenido encima que crece, cambio de
 * breakpoint, texto que reflowa).
 *
 * Formulas, con s = offsetDeScroll - inicioDelTrack  (es decir s = -rect.top):
 *
 *   seccion mas alta que el viewport (el caso sticky/pin):
 *     s = 0        -> la seccion toca arriba          -> 0
 *     s = travel   -> la seccion termina de pasar     -> 1
 *     travel = alturaSeccion - alturaViewport
 *
 *   seccion mas baja que el viewport (sin pin):
 *     se usa su paso completo por el viewport, de entrar por abajo a salir
 *     por arriba: (s + viewport) / (alturaSeccion + viewport)
 */
function createSectionScrollSource(element: HTMLElement): ScrollSource {
    const container = findScrollableAncestor(element)

    const readScrollOffset = () => {
        if (container) return container.scrollTop
        const doc = document.scrollingElement || document.documentElement
        return doc.scrollTop
    }
    const readViewport = () => {
        if (container) {
            return {
                top: container.getBoundingClientRect().top,
                height: container.clientHeight,
            }
        }
        return {
            top: 0,
            height: window.innerHeight || document.documentElement.clientHeight,
        }
    }

    let resolved = resolveScrollTrack(element, readViewport().height)
    let trackStart = 0
    let trackHeight = 0
    let viewportHeight = 0
    let travel = 0
    let lastRect = 0

    function measure() {
        // La eleccion del track puede cambiar con el breakpoint (un wrapper deja
        // de ser sticky, una seccion cambia de altura), asi que se reevalua.
        const viewport = readViewport()
        resolved = resolveScrollTrack(element, viewport.height)
        const rect = resolved.track.getBoundingClientRect()
        viewportHeight = viewport.height
        trackHeight = rect.height
        lastRect = rect.top - viewport.top
        trackStart = readScrollOffset() + lastRect
        travel = trackHeight - viewportHeight
    }

    measure()

    function read(): number {
        // Red de seguridad barata: `window.innerHeight` es una lectura de
        // propiedad, no fuerza layout. Si el viewport cambio de alto y ningun
        // observer llego a tiempo (cambio de breakpoint, rotacion, pestana en
        // segundo plano), se releen las metricas antes de calcular. Solo entra
        // cuando el alto cambia de verdad, asi que no hay coste por evento.
        if (!container) {
            const vh = window.innerHeight || document.documentElement.clientHeight
            if (vh !== viewportHeight) measure()
        }
        const s = readScrollOffset() - trackStart
        if (travel > 1) return clamp01(s / travel)
        const total = trackHeight + viewportHeight
        return total > 0 ? clamp01((s + viewportHeight) / total) : 0
    }

    return {
        read,
        measure,
        metrics() {
            return {
                mode: "SECTION",
                resolvedBy: resolved.resolvedBy,
                trackTag:
                    resolved.track === element
                        ? "(componente)"
                        : resolved.track.tagName.toLowerCase(),
                sectionTop: Math.round(trackStart - readScrollOffset()),
                sectionHeight: Math.round(trackHeight),
                viewportHeight: Math.round(viewportHeight),
                travel: Math.round(travel),
                raw: read(),
                warning: resolved.warning,
            }
        },
        subscribe(callback) {
            const target: EventTarget = container ?? window
            const onScroll = () => callback()
            const onResize = () => {
                measure()
                callback()
            }

            target.addEventListener("scroll", onScroll, { passive: true })
            window.addEventListener("resize", onResize, { passive: true })

            // Cambios de layout que no disparan resize de ventana: altura de la
            // seccion, contenido encima que crece, cambio de breakpoint.
            let observer: ResizeObserver | null = null
            if (typeof ResizeObserver !== "undefined") {
                observer = new ResizeObserver(onResize)
                observer.observe(resolved.track)
                if (document.body) observer.observe(document.body)
            }

            // Framer coloca el layout despues del primer paint: una relectura
            // diferida un frame. No es un bucle continuo.
            const settle = requestAnimationFrame(onResize)

            return () => {
                cancelAnimationFrame(settle)
                target.removeEventListener("scroll", onScroll)
                window.removeEventListener("resize", onResize)
                if (observer) observer.disconnect()
            }
        },
    }
}

/**
 * PAGE — modo legacy de la V0.2.0: progreso del scroll global de la pagina.
 * Se conserva solo para comparar y depurar. No es el modo por defecto porque
 * hace que la animacion dependa de donde este colocado el componente.
 */
function createPageScrollSource(element: HTMLElement): ScrollSource {
    const container = findScrollableAncestor(element)

    const read = () => {
        const node = container ?? document.scrollingElement ?? document.documentElement
        const max = node.scrollHeight - node.clientHeight
        return max > 0 ? clamp01(node.scrollTop / max) : 0
    }

    return {
        read,
        measure() {},
        metrics() {
            const node = container ?? document.scrollingElement ?? document.documentElement
            return {
                mode: "PAGE",
                resolvedBy: "scroll global (legacy)",
                trackTag: container ? container.tagName.toLowerCase() : "document",
                sectionTop: 0,
                sectionHeight: Math.round(node.scrollHeight),
                viewportHeight: Math.round(node.clientHeight),
                travel: Math.round(node.scrollHeight - node.clientHeight),
                raw: read(),
                warning: null,
            }
        },
        subscribe(callback) {
            const target: EventTarget = container ?? window
            target.addEventListener("scroll", callback, { passive: true })
            window.addEventListener("resize", callback, { passive: true })
            return () => {
                target.removeEventListener("scroll", callback)
                window.removeEventListener("resize", callback)
            }
        },
    }
}

function createScrollSource(
    element: HTMLElement,
    mode: ScrollMode = "SECTION"
): ScrollSource {
    return mode === "PAGE"
        ? createPageScrollSource(element)
        : createSectionScrollSource(element)
}

// ---------------------------------------------------------------------------
// MATH
// ---------------------------------------------------------------------------

/**
 * Capacidad REAL de puntero, no deducida del ancho.
 *
 * Un iPad con teclado y trackpad reporta hover:hover + pointer:fine y si puede
 * tener hover; un portatil tactil estrecho no deja de tener raton por ser
 * estrecho. Por eso se pregunta por capacidades, no por breakpoint.
 */
function hasFinePointer(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) return true
    return (
        window.matchMedia("(hover: hover)").matches &&
        window.matchMedia("(pointer: fine)").matches
    )
}

function clampSigned(value: number): number {
    return value < -1 ? -1 : value > 1 ? 1 : value
}

function clamp01(value: number): number {
    return value < 0 ? 0 : value > 1 ? 1 : value
}

/**
 * Remap lineal del progreso LOCAL de la seccion al rango [start, end] -> 0..1.
 *
 * V0.2.1: start/end son fracciones del recorrido de la seccion, no porcentajes
 * de la pagina. Con Start 0 / End 1 se usa todo el recorrido local; con
 * Start .2 / End .8, MASTER_SCROLL recorre 0->1 solo dentro de ese tramo
 * central de la seccion.
 *
 * Sin easing: el easing ya esta authored dentro de MASTER_SCROLL.
 */
function remapProgress(raw: number, start: number, end: number): number {
    const lo = clamp01(Math.min(start, end))
    const hi = clamp01(Math.max(start, end))
    if (hi - lo < 1e-6) return raw >= hi ? 1 : 0
    return clamp01((raw - lo) / (hi - lo))
}

// ---------------------------------------------------------------------------
// PROPS
// ---------------------------------------------------------------------------

interface Props {
    /** URL que Framer genera para el archivo elegido con ControlType.File. */
    glb?: string
    /** Poster. Se ve mientras carga y sustituye al 3D si algo falla. */
    fallbackImage?: string
    /** URL del bundle ESM ya compilado. Static File de Framer, p.ej. /assets/... */
    bundleUrl: string
    quality: QualityLevel
    playbackMode: PlaybackMode
    introClip: string
    loopClip: string
    scrollMode: ScrollMode
    scrollEnabled: boolean
    scrollStart: number
    scrollEnd: number
    staticProgress: number
    pointerEnabled: boolean
    pointerStrength: number
    grabEnabled: boolean
    grabStrength: number
    returnOnRelease: boolean
    responsive: boolean
    framingMode: FramingMode
    reducedMotionMode: ReducedMotionMode
    debug: boolean
    style?: React.CSSProperties
}

// ---------------------------------------------------------------------------
// COMPONENTE
// ---------------------------------------------------------------------------

export default function Shuriken_3d(props: Props) {
    const {
        glb,
        fallbackImage,
        bundleUrl = "",
        quality = "AUTO",
        playbackMode = "Scroll",
        introClip = "",
        loopClip = "",
        scrollMode = "SECTION",
        scrollEnabled = true,
        scrollStart = 0,
        scrollEnd = 1,
        staticProgress = 0,
        pointerEnabled = true,
        pointerStrength = 1,
        grabEnabled = true,
        grabStrength = 1,
        returnOnRelease = true,
        responsive = true,
        framingMode = "Auto",
        reducedMotionMode = "Respect",
        debug = false,
        style,
    } = props

    const target = RenderTarget.current()
    const isCanvasLike =
        target === RenderTarget.canvas || target === RenderTarget.thumbnail

    const mountRef = React.useRef<HTMLDivElement>(null)
    const [experience, setExperience] = React.useState<ExperienceInstance | null>(
        null
    )
    const [error, setError] = React.useState<ExperienceError | null>(null)

    // Quality vigente sin meterla en las deps del efecto de montaje: cambiar
    // quality NUNCA debe reconstruir la experiencia, pero si cambia el GLB o el
    // bundle la nueva instancia debe nacer con la quality actual.
    const qualityRef = React.useRef<QualityLevel>(quality)
    qualityRef.current = quality

    // Ultimo progress realmente enviado a setProgress(): evita reenviar el mismo
    // valor cuando el navegador dispara varios scroll events por frame.
    const lastProgressRef = React.useRef<number>(-1)

    // Fuente de scroll viva, solo para que el HUD pueda leer sus metricas.
    const scrollSourceRef = React.useRef<ScrollSource | null>(null)

    const trimmedBundleUrl = bundleUrl.trim()

    // Movimiento reducido: preferencia del sistema, salvo que se ignore.
    const reduceMotion = React.useMemo(
        () => reducedMotionMode === "Respect" && systemPrefersReducedMotion(),
        [reducedMotionMode]
    )
    const webglOk = React.useMemo(() => browserHasWebGL(), [])

    // ---------------------------------------------------------------- MOUNT
    // Solo el bundle y el GLB recrean la experiencia. Ninguna otra property.
    React.useEffect(() => {
        if (isCanvasLike) return

        if (!trimmedBundleUrl) {
            setError({ code: "CONFIGURATION_REQUIRED" })
            return
        }
        if (!glb) {
            setError({ code: "GLB_REQUIRED" })
            return
        }
        // Estos dos cortan ANTES de descargar el bundle.
        if (quality === "FALLBACK") {
            setError({ code: "QUALITY_FALLBACK" })
            return
        }
        if (!webglOk) {
            setError({ code: "WEBGL_UNAVAILABLE" })
            return
        }

        const mount = mountRef.current
        if (!mount) return

        let cancelled = false
        let instance: ExperienceInstance | null = null
        let resizeObserver: ResizeObserver | null = null
        let intersectionObserver: IntersectionObserver | null = null

        setError(null)

        const rect = mount.getBoundingClientRect()
        const width = Math.max(1, Math.round(rect.width))
        const height = Math.max(1, Math.round(rect.height))

        const boot = async () => {
            let module: ExperienceModule
            try {
                module = await loadExperienceModule(trimmedBundleUrl)
            } catch (failure) {
                // Una URL rota no debe quedar cacheada como fallo permanente.
                moduleCache.delete(trimmedBundleUrl)
                throw { code: "MODULE_IMPORT_FAILED" as const, cause: failure }
            }
            if (!module || !module.ShurikenExperience) {
                moduleCache.delete(trimmedBundleUrl)
                throw {
                    code: "MODULE_IMPORT_FAILED" as const,
                    cause: new Error("El bundle no exporta ShurikenExperience"),
                }
            }
            try {
                return await module.ShurikenExperience.create({
                    container: mount,
                    glbUrl: glb, // la URL que entrega ControlType.File, tal cual
                    quality: qualityRef.current,
                    width,
                    height,
                    // Sin bucle de reintentos: el runtime avisa una vez y aqui
                    // se pasa a poster.
                    onContextLost: (reason: string) => {
                        setError({ code: "WEBGL_CONTEXT_LOST", detail: reason })
                    },
                })
            } catch (failure) {
                throw { code: "GLB_LOAD_FAILED" as const, cause: failure }
            }
        }

        boot()
            .then((created) => {
                // Strict Mode / cambio rapido de props: si el cleanup ya corrio
                // mientras la carga estaba en vuelo, esta instancia se destruye
                // aqui y nunca coexiste con la siguiente.
                if (cancelled) {
                    created.dispose()
                    return
                }

                instance = created
                liveInstances += 1

                // Camara de produccion explicita. La camara DEBUG no se activa
                // nunca desde Framer.
                created.useCamera("CAM_Hero")

                // RESIZE: tamano real del contenedor, sin dimensiones hardcoded.
                // ResizeObserver entrega como mucho una notificacion por frame,
                // asi que no hace falta throttle ni un RAF de coalescencia.
                resizeObserver = new ResizeObserver((entries) => {
                    const entry = entries[0]
                    if (!entry) return
                    const box = entry.contentRect
                    created.resize(
                        Math.max(1, Math.round(box.width)),
                        Math.max(1, Math.round(box.height))
                    )
                })
                resizeObserver.observe(mount)

                // OFFSCREEN: solo para y arranca el render loop existente. No
                // resetea progress, no toca la pose, no recarga el GLB, no
                // reconstruye renderer ni environment, no revierte el shader
                // patch. El scrub es muestreo absoluto: al volver, la pose ya
                // es la correcta.
                intersectionObserver = new IntersectionObserver(
                    (entries) => {
                        const entry = entries[0]
                        if (!entry) return
                        if (entry.isIntersecting) created.start()
                        else created.stop()
                    },
                    { rootMargin: "200px", threshold: 0 }
                )
                intersectionObserver.observe(mount)

                setExperience(created)
            })
            .catch((failure: any) => {
                // Siempre, incluso si ya se desmonto: create() puede haber
                // dejado un canvas huerfano antes de fallar.
                hardResetMount(mount)
                if (cancelled) return
                const code: ErrorCode =
                    failure && failure.code ? failure.code : "MODULE_IMPORT_FAILED"
                const cause = failure && failure.cause ? failure.cause : failure
                setError({
                    code,
                    detail: String((cause as Error)?.message ?? cause),
                })
            })

        return () => {
            cancelled = true
            if (resizeObserver) resizeObserver.disconnect()
            if (intersectionObserver) intersectionObserver.disconnect()
            if (instance) {
                liveInstances -= 1
                disposedInstances.add(instance)
                instance.dispose() // idempotente en la experiencia
            }
            instance = null
            setExperience(null)
        }
    }, [isCanvasLike, glb, trimmedBundleUrl, quality, webglOk])

    // -------------------------------------------------------------- QUALITY
    // Conexion directa. Ninguna logica de DPR / transmission / environment /
    // bloom se duplica aqui: eso pertenece a la experiencia.
    React.useEffect(() => {
        if (!isAlive(experience)) return
        if (quality === "FALLBACK") return   // se gestiona en el montaje
        experience.setQuality(quality)
    }, [experience, quality])

    // -------------------------------------------------------- PLAYBACK MODE
    // Un solo modo activo. Los modos no se mezclan: solo el modo Scroll
    // suscribe la fuente de scroll.
    React.useEffect(() => {
        if (!isAlive(experience)) return

        // Movimiento reducido: nada arranca solo. Se queda en una pose
        // estable y el scroll, que si es accion del usuario, sigue mandando.
        if (
            reduceMotion &&
            (playbackMode === "Cinematic Hero" ||
                playbackMode === "IntroLoop" ||
                playbackMode === "Loop")
        ) {
            experience.setProgress(clamp01(staticProgress))
            return
        }

        if (playbackMode === "Cinematic Hero") {
            experience.play("CINEMATIC_HERO")
            return
        }

        // La secuencia y el encadenado viven en el runtime: aqui solo se
        // declara que clips usar. Si no existen, el runtime avisa y se queda
        // en IDLE; nunca se inventa una animacion.
        if (playbackMode === "IntroLoop") {
            // V0.2.6: el runtime nuevo trae playMotion() (intro matte->glass +
            // loop spin + acentos). Si el bundle es anterior, cae a la secuencia
            // generica declarando los clips del GLB final.
            if (typeof (experience as any).playMotion === "function") {
                ;(experience as any).playMotion()
            } else {
                experience.playSequence?.({
                    intro: introClip.trim() || "INTRO_Appear",
                    loop: loopClip.trim() || "LOOP_Spin",
                })
            }
            return
        }

        if (playbackMode === "Loop") {
            experience.playSequence?.({
                intro: null,
                loop: loopClip.trim() || "LOOP_Spin",
            })
            return
        }

        if (playbackMode === "Static") {
            lastProgressRef.current = -1
            experience.setProgress(clamp01(staticProgress))
            return
        }

        // playbackMode === "Scroll"
        if (!scrollEnabled) {
            // Sin listeners. Se mantiene la pose actual; en montaje limpio la
            // experiencia ya esta en progress 0.
            return
        }

        const mount = mountRef.current
        if (!mount) return

        const source = createScrollSource(mount, scrollMode)
        scrollSourceRef.current = source
        lastProgressRef.current = -1

        const apply = () => {
            const progress = remapProgress(source.read(), scrollStart, scrollEnd)
            // Coalescencia sin latencia: se descarta el valor solo si es
            // identico al ultimo aplicado. Nunca se retrasa un frame.
            if (progress === lastProgressRef.current) return
            lastProgressRef.current = progress
            // setProgress solo fija action.time y evalua el mixer con delta 0.
            // No renderiza: el frame lo pinta el render loop de la experiencia.
            experience.setProgress(progress)
        }

        apply() // sincroniza la pose con la posicion de scroll actual al montar
        const unsubscribe = source.subscribe(apply)
        return () => {
            unsubscribe()
            if (scrollSourceRef.current === source) scrollSourceRef.current = null
        }
    }, [
        experience,
        reduceMotion,
        playbackMode,
        introClip,
        loopClip,
        scrollMode,
        scrollEnabled,
        scrollStart,
        scrollEnd,
        staticProgress,
    ])

    // ------------------------------------------------------- REDUCED MOTION
    React.useEffect(() => {
        if (!isAlive(experience)) return
        experience.setReducedMotion?.(reduceMotion)
    }, [experience, reduceMotion])

    // ---------------------------------------------------------- RESPONSIVE
    // Solo se le dice al runtime QUE perfil usar. El encuadre concreto (offset
    // de camara, distancia, fov) es del bundle: aqui no hay matematica 3D.
    React.useEffect(() => {
        if (!isAlive(experience)) return
        const mode = !responsive ? "off" : framingMode.toLowerCase()
        experience.setViewportProfile?.(mode)
    }, [experience, responsive, framingMode])

    // ----------------------------------------------------- INTERACTION CONFIG
    // El hover se apaga solo donde no hay puntero fino.
    const hoverCapable = React.useMemo(() => hasFinePointer(), [])

    React.useEffect(() => {
        if (!isAlive(experience)) return
        experience.setInteractionConfig?.({
            // Con movimiento reducido el hover no contribuye: es movimiento
            // que el usuario no ha pedido.
            pointer: pointerEnabled && hoverCapable && !reduceMotion,
            grab: grabEnabled,
            pointerStrength,
            grabStrength,
            returnOnRelease,
        })
    }, [
        experience,
        hoverCapable,
        reduceMotion,
        pointerEnabled,
        pointerStrength,
        grabEnabled,
        grabStrength,
        returnOnRelease,
    ])

    // -------------------------------------------------- POINTER + GRAB EVENTS
    // Solo captura y normalizacion. Ninguna matematica 3D vive aqui.
    React.useEffect(() => {
        if (!isAlive(experience)) return
        const mount = mountRef.current
        if (!mount) return
        if (!pointerEnabled && !grabEnabled) return

        // Rect cacheado: normalizar contra el area REAL del componente, nunca
        // contra coordenadas globales de ventana.
        let rect = mount.getBoundingClientRect()
        const remeasure = () => {
            rect = mount.getBoundingClientRect()
        }

        // Distingue tap de drag. Todavia no dispara nada: solo deja la
        // distincion preparada para los clips de click de mas adelante.
        const DRAG_THRESHOLD_PX = 6

        let activePointerId: number | null = null
        let startX = 0
        let startY = 0
        let dragging = false
        let gestureIsTouch = false

        const endGesture = (pointerId: number) => {
            try {
                if (mount.hasPointerCapture(pointerId)) {
                    mount.releasePointerCapture(pointerId)
                }
            } catch {
                /* el puntero ya no existe */
            }
            activePointerId = null
            if (dragging) {
                dragging = false
                // El runtime decide: volver a neutral o quedarse donde estaba.
                experience.setGrab?.(0, 0, false)
            }
        }

        const onPointerDown = (event: PointerEvent) => {
            if (!grabEnabled) return
            if (event.pointerType === "mouse" && event.button !== 0) return
            remeasure()
            activePointerId = event.pointerId
            gestureIsTouch = event.pointerType !== "mouse"
            startX = event.clientX
            startY = event.clientY
            dragging = false
        }

        const onPointerMove = (event: PointerEvent) => {
            if (activePointerId !== null && event.pointerId === activePointerId) {
                const dx = event.clientX - startX
                const dy = event.clientY - startY

                if (!dragging) {
                    if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
                    // En touch, un gesto mas vertical que horizontal es scroll de
                    // pagina: se cede. La pagina siempre gana.
                    if (gestureIsTouch && Math.abs(dy) > Math.abs(dx)) {
                        endGesture(event.pointerId)
                        return
                    }
                    dragging = true
                    try {
                        mount.setPointerCapture(event.pointerId)
                    } catch {
                        /* sin captura: el drag sigue funcionando dentro del rect */
                    }
                }

                // Arrastrar media anchura/altura = recorrido completo de grab.
                experience.setGrab?.(
                    clampSigned(dx / (rect.width * 0.5)),
                    clampSigned(-dy / (rect.height * 0.5)),
                    true
                )
                return
            }

            // Hover: solo raton/lapiz, y solo si no se esta arrastrando.
            if (!pointerEnabled || !hoverCapable) return
            if (event.pointerType === "touch") return
            experience.setPointer?.(
                clampSigned(((event.clientX - rect.left) / rect.width) * 2 - 1),
                clampSigned(-((((event.clientY - rect.top) / rect.height) * 2) - 1))
            )
        }

        const onPointerUp = (event: PointerEvent) => {
            if (activePointerId === null || event.pointerId !== activePointerId) return
            endGesture(event.pointerId)
        }

        const onPointerLeave = () => {
            if (pointerEnabled && hoverCapable) experience.setPointer?.(0, 0)
        }

        mount.addEventListener("pointerdown", onPointerDown)
        mount.addEventListener("pointermove", onPointerMove)
        mount.addEventListener("pointerup", onPointerUp)
        mount.addEventListener("pointercancel", onPointerUp)
        mount.addEventListener("pointerleave", onPointerLeave)
        window.addEventListener("resize", remeasure, { passive: true })
        window.addEventListener("scroll", remeasure, { passive: true })

        let observer: ResizeObserver | null = null
        if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(remeasure)
            observer.observe(mount)
        }

        return () => {
            if (activePointerId !== null) endGesture(activePointerId)
            mount.removeEventListener("pointerdown", onPointerDown)
            mount.removeEventListener("pointermove", onPointerMove)
            mount.removeEventListener("pointerup", onPointerUp)
            mount.removeEventListener("pointercancel", onPointerUp)
            mount.removeEventListener("pointerleave", onPointerLeave)
            window.removeEventListener("resize", remeasure)
            window.removeEventListener("scroll", remeasure)
            if (observer) observer.disconnect()
        }
    }, [experience, pointerEnabled, grabEnabled, hoverCapable])

    // ----------------------------------------------------------------- DEBUG
    const [stats, setStats] = React.useState<ExperienceStats | null>(null)
    const [scrollMetrics, setScrollMetrics] =
        React.useState<ScrollMetrics | null>(null)

    React.useEffect(() => {
        if (!debug || !isAlive(experience)) {
            setStats(null)
            return
        }
        // setInterval, no requestAnimationFrame: la telemetria no debe anadir
        // otro loop de frame al lado del de la experiencia. Lee la fuente que ya
        // esta viva; no crea una segunda.
        const id = window.setInterval(() => {
            setStats(experience.stats)
            const source = scrollSourceRef.current
            setScrollMetrics(source ? source.metrics() : null)
        }, 250)
        return () => window.clearInterval(id)
    }, [debug, experience])

    // ---------------------------------------------------------------- RENDER
    const containerStyle: React.CSSProperties = {
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "#0b0c0e",
        ...style,
    }

    if (isCanvasLike) {
        const pending = !trimmedBundleUrl
            ? ERROR_TEXT.CONFIGURATION_REQUIRED
            : !glb
              ? ERROR_TEXT.GLB_REQUIRED
              : "WebGL desactivado en canvas."
        return (
            <div style={containerStyle}>
                <Notice
                    title="Shuriken 3D"
                    lines={[
                        pending,
                        "Abre Preview para probar scroll, resize y playback.",
                        "baseline: shuriken-optical-glass-production-01",
                    ]}
                />
            </div>
        )
    }

    // El poster tapa el canvas hasta que la experiencia esta lista, y se
    // desvanece. Evita el flash negro mientras carga el GLB y el environment.
    const posterVisible = !!fallbackImage && (!experience || !!error)

    return (
        <div style={containerStyle}>
            <div
                ref={mountRef}
                style={{
                    position: "absolute",
                    inset: 0,
                    // pan-y, NUNCA "none": el arrastre horizontal es del objeto y
                    // el vertical se lo queda la pagina. Con touch-action:none el
                    // usuario no podria hacer scroll con el dedo sobre el hero.
                    touchAction: "pan-y",
                }}
            />
            {fallbackImage && (
                <img
                    src={fallbackImage}
                    alt=""
                    draggable={false}
                    style={{
                        position: "absolute",
                        inset: 0,
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        opacity: posterVisible ? 1 : 0,
                        transition: "opacity 320ms ease",
                        pointerEvents: "none",
                    }}
                />
            )}
            {/* Sin poster no se deja al usuario a oscuras: aviso limpio. El
                codigo tecnico solo se muestra con Debug. */}
            {error && !fallbackImage && (
                <Notice
                    title={debug ? error.code : "Shuriken 3D"}
                    lines={
                        debug
                            ? [ERROR_TEXT[error.code], error.detail ?? ""].filter(Boolean)
                            : [ERROR_TEXT[error.code]]
                    }
                    tone="error"
                />
            )}
            {error && fallbackImage && debug && (
                <Notice
                    title={error.code}
                    lines={[ERROR_TEXT[error.code], error.detail ?? ""].filter(Boolean)}
                    tone="error"
                />
            )}
            {debug && stats && (
                <DebugHud
                    stats={stats}
                    scroll={scrollMetrics}
                    playbackMode={playbackMode}
                    scrollStart={scrollStart}
                    scrollEnd={scrollEnd}
                />
            )}
        </div>
    )
}

// ---------------------------------------------------------------------------
// UI AUXILIAR
// ---------------------------------------------------------------------------

function Notice({
    title,
    lines,
    tone = "neutral",
}: {
    title: string
    lines: string[]
    tone?: "neutral" | "error"
}) {
    return (
        <div
            style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: 20,
                textAlign: "center",
                color: "#e9edf2",
                background: "#0b0c0e",
                font: "12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            }}
        >
            <div
                style={{
                    letterSpacing: "0.1em",
                    color: tone === "error" ? "#ff9d7a" : "#e9edf2",
                    opacity: 0.9,
                }}
            >
                {title}
            </div>
            {lines.map((line, index) => (
                <div key={index} style={{ opacity: 0.45, maxWidth: 460 }}>
                    {line}
                </div>
            ))}
        </div>
    )
}

function DebugHud({
    stats,
    scroll,
    playbackMode,
    scrollStart,
    scrollEnd,
}: {
    stats: ExperienceStats
    scroll: ScrollMetrics | null
    playbackMode: PlaybackMode
    scrollStart: number
    scrollEnd: number
}) {
    const canvasCount =
        typeof document !== "undefined"
            ? document.querySelectorAll("canvas").length
            : 0

    const rows: [string, string][] = [
        ["baseline", String(stats.baselineId)],
        ["render mode", `${stats.renderMode}${stats.isPlaying ? " · playing" : ""}`],
        ["running / doc", `${stats.isRunning} / ${stats.isDocumentVisible}`],
        ["renders / invalid.", `${stats.renderCount} / ${stats.invalidateCount}`],
        ["cpu submit", `${stats.cpuSubmitMs} ms · no es fps`],
        [
            "pointer",
            `${stats.pointer[0].toFixed(2)}, ${stats.pointer[1].toFixed(2)}`,
        ],
        [
            "grab",
            `${stats.grab[0].toFixed(2)}, ${stats.grab[1].toFixed(2)}${stats.dragging ? " · drag" : ""}`,
        ],
        [
            "yaw / pitch",
            `${stats.interactionYawDeg}° / ${stats.interactionPitchDeg}°${stats.interactionSettled ? " · settled" : ""}`,
        ],
        ["playback", `${stats.playbackState} · ${playbackMode}`],
        [
            "intro / loop",
            `${stats.introClip ?? "-"} / ${stats.loopClip ?? "-"}`,
        ],
        ["clips en glb", stats.clipNames.join(", ") || "-"],
        ["mode", `${playbackMode} / ${stats.mode ?? "-"}`],
        ["clip", `${stats.clip ?? "-"}  t=${stats.clipTime.toFixed(4)}s`],
        ["camera", String(stats.camera)],
        ["scroll mode", scroll ? scroll.mode : "-"],
        ["track", scroll ? `${scroll.trackTag} · ${scroll.resolvedBy}` : "-"],
        ["section raw", scroll ? scroll.raw.toFixed(4) : "-"],
        [
            "mapped",
            scroll
                ? remapProgress(scroll.raw, scrollStart, scrollEnd).toFixed(4)
                : "-",
        ],
        [
            "section top / h",
            scroll ? `${scroll.sectionTop} / ${scroll.sectionHeight}` : "-",
        ],
        [
            "viewport / travel",
            scroll ? `${scroll.viewportHeight} / ${scroll.travel}` : "-",
        ],
        ["range", `${scrollStart.toFixed(2)} -> ${scrollEnd.toFixed(2)}`],
        ["progress", stats.progress.toFixed(4)],
        [
            "quality",
            `${stats.requestedQuality} -> ${stats.effectiveQuality}  bloom=${stats.bloom ? "on" : "off"}`,
        ],
        [
            "dpr / framebuffer",
            `${stats.effectiveDpr} · ${stats.framebuffer[0]}x${stats.framebuffer[1]}`,
        ],
        [
            "webgl / reduced",
            `${stats.webglAvailable ? "ok" : "perdido"} / ${stats.reducedMotion ? "reduce" : "normal"}`,
        ],
        [
            "viewport",
            `${stats.width} x ${stats.height} · aspect ${stats.aspect}`,
        ],
        [
            "responsive",
            `${stats.responsiveProfile} (${stats.responsiveMode})`,
        ],
        [
            "dist / fov",
            `x${stats.distanceMultiplier} / ${stats.fovOffset >= 0 ? "+" : ""}${stats.fovOffset}°`,
        ],
        [
            "camera offset",
            `${stats.cameraOffset[0]}, ${stats.cameraOffset[1]}, ${stats.cameraOffset[2]}`,
        ],
        [
            "pointer / grab ef.",
            `${stats.effectivePointerScale} / ${stats.effectiveGrabScale}`,
        ],
        ["renderer size", `${stats.size[0]} x ${stats.size[1]}`],
        ["effective dpr", String(stats.pixelRatio)],
        ["draw calls", `${stats.drawCalls}  tris=${stats.triangles}`],
        ["textures", String(stats.textures)],
        ["canvas count", String(canvasCount)],
        ["live instances", String(liveInstances)],
    ]

    return (
        <div
            style={{
                position: "absolute",
                left: 12,
                top: 12,
                zIndex: 10,
                pointerEvents: "none",
                maxWidth: 340,
                padding: "10px 12px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.10)",
                background: "rgba(10,12,15,0.62)",
                backdropFilter: "blur(10px)",
                color: "#e9edf2",
                font: "11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            }}
        >
            <div
                style={{
                    opacity: 0.55,
                    letterSpacing: "0.13em",
                    textTransform: "uppercase",
                    marginBottom: 6,
                }}
            >
                framer adapter v0.2.5
            </div>
            {scroll && scroll.warning && (
                <div
                    style={{
                        marginBottom: 6,
                        padding: "4px 6px",
                        borderRadius: 6,
                        background: "rgba(255,157,122,0.14)",
                        color: "#ff9d7a",
                    }}
                >
                    {scroll.warning}
                </div>
            )}
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
                <tbody>
                    {rows.map(([label, value]) => (
                        <tr key={label}>
                            <td
                                style={{
                                    opacity: 0.45,
                                    paddingRight: 10,
                                    whiteSpace: "nowrap",
                                    verticalAlign: "top",
                                }}
                            >
                                {label}
                            </td>
                            <td style={{ verticalAlign: "top" }}>{value}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

// ---------------------------------------------------------------------------
// PROPERTY CONTROLS
// ---------------------------------------------------------------------------
// Solo lo listado. El look production-01 esta congelado: no se expone IOR,
// dispersion, thickness, bloom, environment, refraction knee, iridescence,
// tone mapping ni exposure.

addPropertyControls(Shuriken_3d, {
    glb: {
        type: ControlType.File,
        title: "GLB",
        allowedFileTypes: ["glb", "gltf"],
    },
    fallbackImage: {
        type: ControlType.File,
        title: "Fallback Image",
        allowedFileTypes: ["png", "jpg", "jpeg", "webp", "avif"],
    },
    bundleUrl: {
        type: ControlType.String,
        title: "Experience Bundle URL",
        placeholder: "/assets/shuriken-experience.bundle.js",
        defaultValue: "",
    },
    quality: {
        type: ControlType.Enum,
        title: "Quality",
        options: ["AUTO", "HIGH", "MEDIUM", "LOW", "FALLBACK"],
        optionTitles: ["Auto", "High", "Medium", "Low", "Fallback"],
        defaultValue: "AUTO",
    },
    playbackMode: {
        type: ControlType.Enum,
        title: "Playback",
        options: ["Scroll", "IntroLoop", "Loop", "Cinematic Hero", "Static"],
        optionTitles: [
            "Scroll",
            "Intro → Loop",
            "Loop",
            "Cinematic Hero",
            "Static",
        ],
        defaultValue: "Scroll",
    },
    introClip: {
        type: ControlType.String,
        title: "Intro Clip",
        placeholder: "INTRO_Hero",
        defaultValue: "",
        hidden: (props: Partial<Props>) => props.playbackMode !== "IntroLoop",
    },
    loopClip: {
        type: ControlType.String,
        title: "Loop Clip",
        placeholder: "LOOP_Idle",
        defaultValue: "",
        hidden: (props: Partial<Props>) =>
            props.playbackMode !== "IntroLoop" && props.playbackMode !== "Loop",
    },
    scrollEnabled: {
        type: ControlType.Boolean,
        title: "Scroll",
        defaultValue: true,
        hidden: (props: Partial<Props>) => props.playbackMode !== "Scroll",
    },
    // Nota: aunque el modo inicial sea Intro/Loop, en cuanto el usuario hace
    // scroll el runtime pasa a SCROLL. Estos controles siguen gobernando ese
    // tramo, por eso no se ocultan fuera del modo Scroll.
    scrollMode: {
        type: ControlType.Enum,
        title: "Scroll Mode",
        options: ["SECTION", "PAGE"],
        optionTitles: ["Section (default)", "Page (legacy)"],
        defaultValue: "SECTION",
        hidden: (props: Partial<Props>) =>
            props.playbackMode !== "Scroll" || !props.scrollEnabled,
    },
    scrollStart: {
        type: ControlType.Number,
        title: "Start",
        min: 0,
        max: 1,
        step: 0.01,
        displayStepper: false,
        defaultValue: 0,
        hidden: (props: Partial<Props>) =>
            props.playbackMode !== "Scroll" || !props.scrollEnabled,
    },
    scrollEnd: {
        type: ControlType.Number,
        title: "End",
        min: 0,
        max: 1,
        step: 0.01,
        displayStepper: false,
        defaultValue: 1,
        hidden: (props: Partial<Props>) =>
            props.playbackMode !== "Scroll" || !props.scrollEnabled,
    },
    staticProgress: {
        type: ControlType.Number,
        title: "Static Progress",
        min: 0,
        max: 1,
        step: 0.001,
        displayStepper: false,
        defaultValue: 0,
        hidden: (props: Partial<Props>) => props.playbackMode !== "Static",
    },
    pointerEnabled: {
        type: ControlType.Boolean,
        title: "Pointer",
        defaultValue: true,
    },
    pointerStrength: {
        type: ControlType.Number,
        title: "Pointer Strength",
        min: 0,
        max: 2,
        step: 0.05,
        displayStepper: false,
        defaultValue: 1,
        hidden: (props: Partial<Props>) => !props.pointerEnabled,
    },
    grabEnabled: {
        type: ControlType.Boolean,
        title: "Grab",
        defaultValue: true,
    },
    grabStrength: {
        type: ControlType.Number,
        title: "Grab Strength",
        min: 0,
        max: 2,
        step: 0.05,
        displayStepper: false,
        defaultValue: 1,
        hidden: (props: Partial<Props>) => !props.grabEnabled,
    },
    returnOnRelease: {
        type: ControlType.Boolean,
        title: "Return On Release",
        defaultValue: true,
        hidden: (props: Partial<Props>) => !props.grabEnabled,
    },
    responsive: {
        type: ControlType.Boolean,
        title: "Responsive",
        defaultValue: true,
    },
    framingMode: {
        type: ControlType.Enum,
        title: "Framing",
        options: ["Auto", "Desktop", "Tablet", "Mobile"],
        optionTitles: ["Auto", "Desktop", "Tablet", "Mobile"],
        defaultValue: "Auto",
        hidden: (props: Partial<Props>) => !props.responsive,
    },
    reducedMotionMode: {
        type: ControlType.Enum,
        title: "Reduced Motion",
        options: ["Respect", "Ignore"],
        optionTitles: ["Respect System", "Ignore"],
        defaultValue: "Respect",
    },
    debug: {
        type: ControlType.Boolean,
        title: "Debug",
        defaultValue: false,
    },
})
