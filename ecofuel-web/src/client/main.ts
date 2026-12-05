import "./styles.css";
import { DEPARTAMENTOS_RUTAS, estimarTrayecto } from "../data/rutas.ts";
import {
  COMBUSTIBLES_SEN_2026,
  FACTOR_VIAJE_EVITADO_DEFAULT,
  FRANJAS_HORARIAS,
  TOPE_VARIACION_PRECIO_PCT,
  UBER_SIGMA_L,
  UBER_TRUNC_PCT,
  runMonteCarlo,
  type CategoriaVehiculo,
  type CombustibleNombre,
  type SimulationInput,
  type SimulationResult,
  type Vehiculo,
} from "../shared/montecarlo.ts";
import {
  VALID_CATEGORIES,
  VALID_FUELS,
  applyOverrideToVehicle,
  baseVehicles,
  calcCombinadoEpa,
  computeCleanOverride,
  loadCustomVehicles,
  loadPersistedAppState,
  loadVehOverrides,
  recomputeDerivedMetrics,
  saveCustomVehicles,
  savePersistedAppState,
  saveVehOverrides,
  type CondicionesComp,
  type CondicionesRuta,
  type EscenarioComp,
  type VehOverride,
} from "./storage.ts";

type ViewId = "inicio" | "simulador" | "comparar" | "catalogo" | "agregar" | "escenarios";
type RolUsuario = "conductor" | "pasajero";
const VIEW_IDS: ViewId[] = ["inicio", "simulador", "comparar", "catalogo", "agregar", "escenarios"];
const MAX_COMPARAR = 3;

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

let customVehicles: Vehiculo[] = loadCustomVehicles();
let vehOverrides: Record<string, VehOverride> = loadVehOverrides();

// Si habia ediciones viejas sobre vehiculos personalizados, se integran directo al vehiculo personalizado.
{
  let migrated = false;
  customVehicles = customVehicles.map((cv) => {
    const key = String(cv.id);
    if (!vehOverrides[key]) return cv;
    migrated = true;
    const merged = applyOverrideToVehicle(cv, vehOverrides);
    delete vehOverrides[key];
    return merged;
  });
  if (migrated) {
    saveCustomVehicles(customVehicles);
    saveVehOverrides(vehOverrides);
  }
}

function getVehiculoBase(id: number): Vehiculo | undefined {
  return baseVehicles.find((v) => v.id === id);
}

function getVehiculoOriginal(id: number): Vehiculo | undefined {
  return customVehicles.find((v) => v.id === id) ?? getVehiculoBase(id);
}

function estaEditado(id: number): boolean {
  const o = vehOverrides[String(id)];
  return !!o && Object.keys(o).length > 0;
}

function getAllVehicles(): Vehiculo[] {
  return [
    ...customVehicles,
    ...baseVehicles.map((v) => applyOverrideToVehicle(v, vehOverrides)),
  ];
}

function setVehOverride(id: number, cambios: VehOverride): void {
  const customIdx = customVehicles.findIndex((v) => v.id === id);
  if (customIdx !== -1) {
    const current = customVehicles[customIdx];
    const next: Vehiculo = { ...current };
    if (cambios.marca !== undefined && cambios.marca.trim()) next.marca = cambios.marca.trim();
    if (cambios.modelo !== undefined && cambios.modelo.trim()) next.modelo = cambios.modelo.trim();
    if (cambios.anio !== undefined) next.anio = Math.round(cambios.anio);
    if (cambios.categoria !== undefined) next.categoria = cambios.categoria;
    if (cambios.motor_litros !== undefined) next.motor_litros = Math.round(cambios.motor_litros * 10) / 10;
    if (cambios.cilindros !== undefined) next.cilindros = Math.round(cambios.cilindros);
    if (cambios.transmision !== undefined && cambios.transmision.trim()) next.transmision = cambios.transmision.trim();
    if (cambios.combustible_nombre !== undefined && COMBUSTIBLES_SEN_2026[cambios.combustible_nombre]) {
      next.combustible_nombre = cambios.combustible_nombre;
    }
    if (cambios.km_gal_ciudad !== undefined) next.km_gal_ciudad = Math.round(cambios.km_gal_ciudad * 100) / 100;
    if (cambios.km_gal_carretera !== undefined) next.km_gal_carretera = Math.round(cambios.km_gal_carretera * 100) / 100;
    if (cambios.km_gal_combinado !== undefined) {
      next.km_gal_combinado = Math.round(cambios.km_gal_combinado * 100) / 100;
    } else if (cambios.km_gal_ciudad !== undefined || cambios.km_gal_carretera !== undefined) {
      next.km_gal_combinado = calcCombinadoEpa(next.km_gal_ciudad, next.km_gal_carretera);
    }
    customVehicles[customIdx] = recomputeDerivedMetrics(next);
    saveCustomVehicles(customVehicles);
    return;
  }

  const orig = getVehiculoBase(id);
  if (!orig) return;
  const merged = { ...vehOverrides[String(id)], ...cambios };
  const clean = computeCleanOverride(orig, merged);
  if (clean) vehOverrides[String(id)] = clean;
  else delete vehOverrides[String(id)];
  saveVehOverrides(vehOverrides);
}

function restoreVehiculoBase(id: number): void {
  if (!vehOverrides[String(id)]) return;
  delete vehOverrides[String(id)];
  saveVehOverrides(vehOverrides);
}

function restoreAllVehiculosBase(): void {
  vehOverrides = {};
  saveVehOverrides(vehOverrides);
}

function deleteCustomVehicle(id: number): void {
  const before = customVehicles.length;
  customVehicles = customVehicles.filter((v) => v.id !== id);
  if (customVehicles.length === before) return;
  saveCustomVehicles(customVehicles);
  if (state.vehiculoId === id) {
    state.vehiculoId = findDefaultByFuel("Gasolina Regular").id;
  }
  state.compEscenarios = state.compEscenarios.filter((e) => e.vehiculoId !== id);
  if (ultimaSim && ultimaSim.input.vehiculo.id === id) ultimaSim = null;
  if (ultimaComparacion && ultimaComparacion.filas.some((f) => f.veh.id === id)) {
    ultimaComparacion = null;
  }
  persistState();
}

function etiquetaVehiculo(v: Vehiculo): string {
  return `${v.marca} ${v.modelo} (${v.anio})`;
}

// Ayuda contextual (icono "i" con explicacion al pasar el mouse o enfocar con teclado)
function info(texto: string, alinear: "izq" | "der" = "izq"): string {
  return `<span class="info-tip ${alinear === "der" ? "is-right" : ""}" tabindex="0" role="note" aria-label="${esc(texto)}" data-tip="${esc(texto)}">i</span>`;
}

function findDefaultByFuel(fuel: CombustibleNombre): Vehiculo {
  const all = getAllVehicles();
  if (fuel === "Gasolina Regular") {
    return all.find((v) => v.marca === "Toyota" && v.modelo.includes("Corolla") && v.anio >= 2020 && v.combustible_nombre === fuel)
      ?? all.find((v) => v.combustible_nombre === fuel)!;
  }
  if (fuel === "Gasolina Superior") {
    return all.find((v) => v.marca === "Honda" && v.combustible_nombre === fuel)
      ?? all.find((v) => v.combustible_nombre === fuel)!;
  }
  return all.find((v) => v.marca === "Toyota" && v.modelo.includes("Hilux") && v.anio >= 2020)
    ?? all.find((v) => v.combustible_nombre === "Diésel")!;
}

const persisted = loadPersistedAppState();
const defaultVehicleId = findDefaultByFuel("Gasolina Regular").id;

// Estado global de la app (las preferencias editables se respaldan en localStorage sin alterar la info base)
const state = {
  viewport: "desktop" as "desktop" | "mobile",
  view: "inicio" as ViewId,
  rol: (persisted.rol ?? "conductor") as RolUsuario,
  vehiculoId:
    persisted.vehiculoId && getAllVehicles().some((v) => v.id === persisted.vehiculoId)
      ? persisted.vehiculoId
      : defaultVehicleId,

  // Selector de trayecto (Tegucigalpa primero, escalable por departamento)
  deptoId: persisted.deptoId ?? "fm",
  routeMode: (persisted.routeMode ?? "lugares") as "lugares" | "manual",
  origenId: persisted.origenId ?? "kennedy",
  destinoId: persisted.destinoId ?? "unah",
  distanciaManualKm: persisted.distanciaManualKm ?? 8.4,
  idaYVuelta: persisted.idaYVuelta ?? true,

  // Precios de combustible editables (si subio esta semana)
  preciosCombustible: persisted.preciosCombustible ?? ({
    "Gasolina Regular": COMBUSTIBLES_SEN_2026["Gasolina Regular"].precioSenDefault,
    "Gasolina Superior": COMBUSTIBLES_SEN_2026["Gasolina Superior"].precioSenDefault,
    "Diésel": COMBUSTIBLES_SEN_2026["Diésel"].precioSenDefault,
  } as Record<CombustibleNombre, number>),

  // Parametros de simulacion
  cuotaPasajeroL: persisted.cuotaPasajeroL ?? 15,
  horizonteDias: persisted.horizonteDias ?? 20,
  franjaId: persisted.franjaId ?? "pico_am",
  // Viaje de vuelta (solo cuando idaYVuelta): franja y cuota propias
  franjaVueltaId: persisted.franjaVueltaId ?? "pico_pm",
  cuotaVueltaL: persisted.cuotaVueltaL ?? persisted.cuotaPasajeroL ?? 15,

  // Parametros avanzados del modelo
  prob0Pct: persisted.prob0Pct ?? 15,
  prob1Pct: persisted.prob1Pct ?? 45,
  iteraciones: persisted.iteraciones ?? 1000,
  factorEvitadoPct: persisted.factorEvitadoPct ?? Math.round(FACTOR_VIAJE_EVITADO_DEFAULT * 100),
  // Tarifas Taxi/Uber editadas por el usuario, indexadas por ruta
  uberOverrides: persisted.uberOverrides ?? ({} as Record<string, number>),
  avanzadoAbierto: false,
  pasoAbierto: 1 as 1 | 2 | 3,
  simulando: false,

  // Comparar: escenarios (vehiculo + condiciones). Con compMismas, todos usan compComun.
  compMismas: persisted.compMismas ?? true,
  compComun: (persisted.compComun ?? null) as null | CondicionesComp,
  compEscenarios: (persisted.compEscenarios ?? []) as EscenarioComp[],
  compEditAbierto: null as number | null,

  // Modal de edicion de vehiculo
  editModalVehId: null as number | null,
  confirmDeleteVehId: null as number | null,
  confirmRestoreAll: false,

  // Filtros catalogo
  catSearch: "",
  catFuel: "Todos" as "Todos" | CombustibleNombre,
  catTipo: "Todos" as "Todos" | CategoriaVehiculo,
  catDecada: "Todas" as "Todas" | "2000" | "2010" | "2020",
  catSoloEditados: false,
  catLimit: 24,
};

function persistState(): void {
  savePersistedAppState({
    rol: state.rol,
    vehiculoId: state.vehiculoId,
    deptoId: state.deptoId,
    routeMode: state.routeMode,
    origenId: state.origenId,
    destinoId: state.destinoId,
    distanciaManualKm: state.distanciaManualKm,
    idaYVuelta: state.idaYVuelta,
    preciosCombustible: state.preciosCombustible,
    cuotaPasajeroL: state.cuotaPasajeroL,
    horizonteDias: state.horizonteDias,
    franjaId: state.franjaId,
    franjaVueltaId: state.franjaVueltaId,
    cuotaVueltaL: state.cuotaVueltaL,
    prob0Pct: state.prob0Pct,
    prob1Pct: state.prob1Pct,
    iteraciones: state.iteraciones,
    factorEvitadoPct: state.factorEvitadoPct,
    uberOverrides: state.uberOverrides,
    compMismas: state.compMismas,
    compComun: state.compComun,
    compEscenarios: state.compEscenarios,
  });
}

function getSelectedVehicle(): Vehiculo {
  const all = getAllVehicles();
  return all.find((v) => v.id === state.vehiculoId) ?? all[0];
}

function condicionesDesdeSimulador(): CondicionesComp {
  return {
    deptoId: state.deptoId,
    routeMode: state.routeMode,
    origenId: state.origenId,
    destinoId: state.destinoId,
    distanciaManualKm: state.distanciaManualKm,
    idaYVuelta: state.idaYVuelta,
    cuotaPasajeroL: state.cuotaPasajeroL,
    horizonteDias: state.horizonteDias,
    franjaId: state.franjaId,
  };
}

function getRouteInfo(c: CondicionesRuta): { distanciaKm: number; uberMediaL: number; etiqueta: string; deptoNombre: string } {
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === c.deptoId) ?? DEPARTAMENTOS_RUTAS[0];
  if (c.routeMode === "manual" || !depto.disponible || depto.lugares.length === 0) {
    const km = Math.max(1, Number(c.distanciaManualKm) || 8.4);
    const uberMediaL = Math.round(Math.min(260, Math.max(120, 105 + km * 7.8)));
    return {
      distanciaKm: km,
      uberMediaL,
      etiqueta: `Trayecto personalizado (${km} km) · ${depto.ciudadPrincipal}`,
      deptoNombre: depto.nombre,
    };
  }
  const est = estimarTrayecto(depto, c.origenId, c.destinoId);
  return { ...est, deptoNombre: depto.nombre };
}

function getCurrentRouteInfo(): { distanciaKm: number; uberMediaL: number; etiqueta: string; deptoNombre: string } {
  return getRouteInfo(state);
}

function claveRuta(c: CondicionesRuta): string {
  return c.routeMode === "manual"
    ? `manual|${c.deptoId}|${c.distanciaManualKm}`
    : `lugares|${c.deptoId}|${c.origenId}|${c.destinoId}`;
}

function claveRutaActual(): string {
  return claveRuta(state);
}

/** Tarifa media Taxi/Uber de referencia: la editada por el usuario (si existe para esa ruta) o la de la ruta. */
function getUberMediaPara(c: CondicionesRuta, routeUberL: number): number {
  const custom = state.uberOverrides[claveRuta(c)];
  return custom !== undefined ? custom : routeUberL;
}

function getUberMedia(routeUberL: number): number {
  return getUberMediaPara(state, routeUberL);
}

function buildSimInput(): SimulationInput {
  const veh = getSelectedVehicle();
  const route = getCurrentRouteInfo();
  return {
    vehiculo: veh,
    precioCombustibleL: state.preciosCombustible[veh.combustible_nombre],
    distanciaKmIda: route.distanciaKm,
    idaYVuelta: state.idaYVuelta,
    cuotaPasajeroL: state.cuotaPasajeroL,
    horizonteDias: state.horizonteDias,
    franjaId: state.franjaId,
    ...(state.idaYVuelta ? { franjaVueltaId: state.franjaVueltaId, cuotaVueltaL: state.cuotaVueltaL } : {}),
    uberMediaL: getUberMedia(route.uberMediaL),
    iteraciones: state.iteraciones,
    prob0: state.prob0Pct / 100,
    prob1: state.prob1Pct / 100,
    factorViajeEvitado: state.factorEvitadoPct / 100,
  };
}

function firmaSimInput(input: SimulationInput): string {
  const { vehiculo, ...resto } = input;
  return JSON.stringify({
    vehId: vehiculo.id,
    marca: vehiculo.marca,
    modelo: vehiculo.modelo,
    anio: vehiculo.anio,
    kmGal: vehiculo.km_gal_ciudad,
    comb: vehiculo.combustible_nombre,
    ...resto,
  });
}

// Ultima simulacion ejecutada: los resultados solo cambian al presionar "Ejecutar simulacion"
let ultimaSim: {
  firma: string;
  input: SimulationInput;
  result: SimulationResult;
  etiqueta: string;
  hora: string;
} | null = null;

function ejecutarSimulacion(): void {
  const input = buildSimInput();
  ultimaSim = {
    firma: firmaSimInput(input),
    input,
    result: runMonteCarlo(input),
    etiqueta: getCurrentRouteInfo().etiqueta,
    hora: new Date().toLocaleTimeString("es-HN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

function isPriceCustomized(fuel: CombustibleNombre): boolean {
  return Math.abs(state.preciosCombustible[fuel] - COMBUSTIBLES_SEN_2026[fuel].precioSenDefault) > 0.005;
}

function showToast(msg: string): void {
  const t = document.getElementById("toast")!;
  t.textContent = msg;
  t.hidden = false;
  window.clearTimeout((t as unknown as { _tid?: number })._tid);
  (t as unknown as { _tid?: number })._tid = window.setTimeout(() => {
    t.hidden = true;
  }, 2800);
}

function fuelBadgeClass(fuel: CombustibleNombre): string {
  if (fuel === "Gasolina Superior") return "badge-amber";
  if (fuel === "Diésel") return "badge-slate";
  return "badge-emerald";
}

function updateHeaderAndNav(): void {
  // "Agregar vehículo" ya no esta en el menu: se resalta "Vehículos" mientras se usa
  const navActiva: ViewId = state.view === "agregar" ? "catalogo" : state.view;
  document.querySelectorAll<HTMLButtonElement>(".nav-tab, .mob-tab").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.view === navActiva);
  });

  const v = getSelectedVehicle();
  document.querySelectorAll<HTMLButtonElement>(".fd-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.fuelDemo === v.combustible_nombre);
  });

  const ticker = document.getElementById("sen-ticker")!;
  const pReg = state.preciosCombustible["Gasolina Regular"].toFixed(2);
  const pSup = state.preciosCombustible["Gasolina Superior"].toFixed(2);
  const pDie = state.preciosCombustible["Diésel"].toFixed(2);
  const activePrice = state.preciosCombustible[v.combustible_nombre].toFixed(2);
  const anyCustom =
    isPriceCustomized("Gasolina Regular") ||
    isPriceCustomized("Gasolina Superior") ||
    isPriceCustomized("Diésel");

  // Se renderizan ambas versiones; el CSS muestra la corta en celular (marco movil o pantalla angosta)
  ticker.innerHTML = `
    <span class="sen-dot"></span>
    <span class="sen-ticker-short">${anyCustom ? "Ajustado" : "SEN"} L ${activePrice}/gal</span>
    <span class="sen-ticker-full">${anyCustom ? "Precios ajustados" : "SEN Honduras 2026"} · Reg. L ${pReg} · Sup. L ${pSup} · Diésel L ${pDie}/gal</span>`;
}

// ============================================================================
// VISTA 0: INICIO (selector de rol + explicacion breve del modelo)
// ============================================================================
function getContenidoRol(): Record<
  RolUsuario,
  {
    titulo: string;
    sub: string;
    beneficios: Array<{ titulo: string; texto: string }>;
    accesos: Array<{ label: string; view: ViewId }>;
  }
> {
  const totalBase = baseVehicles.length;
  const totalCustom = customVehicles.length;
  const vehTexto =
    totalCustom > 0
      ? `Elige entre ${totalBase} modelos base (2000–2026) y ${totalCustom} tuyos; edita cualquier modelo localmente o agrega el tuyo.`
      : `Elige entre ${totalBase} modelos (2000–2026), edita cualquier modelo localmente o agrega el tuyo.`;

  return {
    conductor: {
      titulo: "¿Cuánto cobrar para que compartir tu carro valga la pena?",
      sub: "Estima qué parte de tu gasto en combustible recuperas al llevar compañeros que hacen tu mismo trayecto.",
      beneficios: [
        { titulo: "Recuperación de gasto", texto: "Porcentaje de tu gasto en combustible que cubren las cuotas de tus pasajeros." },
        { titulo: "Cuota justa", texto: "Prueba distintas cuotas por viaje y observa cómo cambia tu recuperación." },
        { titulo: "Tu vehículo", texto: vehTexto },
      ],
      accesos: [
        { label: "Elegir/agregar mi vehículo", view: "catalogo" }
      ],
    },
    pasajero: {
      titulo: "¿Cuánto ahorras viajando con un compañero en vez de Taxi directo/VIP?",
      sub: "Compara la cuota que aportarías al conductor con la tarifa promedio de un taxi privado en tu trayecto.",
      beneficios: [
        { titulo: "Ahorro vs. Taxi privado", texto: "Diferencia entre lo que pagarías en Uber/InDrive y la cuota compartida." },
        { titulo: "Tu trayecto", texto: "Rutas frecuentes de Tegucigalpa o la distancia exacta que recorres." },
        { titulo: "Impacto ambiental", texto: "Kilogramos de CO₂ que se evitan al consolidar viajes individuales." },
      ],
      accesos: [],
    },
  };
}

const PASOS_MODELO: Array<{ titulo: string; texto: string }> = [
  { titulo: "Configuración", texto: "Vehículo, trayecto, precio del combustible, cuota por viaje y días a simular." },
  { titulo: "1,000 corridas", texto: "El modelo Monte Carlo simula 1,000 periodos posibles, jornada por jornada." },
  {
    titulo: "Variables aleatorias",
    texto: "Cada jornada se sortean los pasajeros (0, 1 o 2), la congestión según el horario y la tarifa de Taxi; cada 5 jornadas, el precio del combustible.",
  },
  {
    titulo: "Resultados",
    texto: "Promedio de las corridas y percentiles: P10 (periodo desfavorable), P50 (típico) y P90 (favorable).",
  },
];

// Ilustracion del hero: trayecto real Col. Kennedy -> UNAH con dos paradas de pasajeros.
// Los puntos estan sobre la curva (extremos de cada tramo Q/T) para que los marcadores calcen.
function renderRutaHeroSvg(): string {
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === "fm") ?? DEPARTAMENTOS_RUTAS[0];
  const ruta = estimarTrayecto(depto, "kennedy", "unah");
  const esConductor = state.rol === "conductor";
  const lblOrigen = esConductor ? "Tú" : "Conductor";
  const lblPax1 = esConductor ? "Pasajero 1" : "Tú";

  return `
    <figure class="home-route-card">
      <svg class="home-route-svg" viewBox="0 0 360 290" role="img"
        aria-label="Trayecto compartido de Col. Kennedy a Ciudad Universitaria con dos paradas de pasajeros">
        <path class="route-line" d="M60 40 Q130 50 125 100 T200 170 T300 250" />
        <circle class="route-pt route-pt-start" cx="60" cy="40" r="8" />
        <circle class="route-pt route-pt-pax ${esConductor ? "" : "is-you"}" cx="125" cy="100" r="7" />
        <circle class="route-pt route-pt-pax" cx="200" cy="170" r="7" />
        <circle class="route-pt route-pt-end" cx="300" cy="250" r="9" />
        <circle class="route-pt-end-core" cx="300" cy="250" r="3.5" />
        <text class="route-lbl ${esConductor ? "is-you" : ""}" x="76" y="44">${lblOrigen}</text>
        <text class="route-lbl ${esConductor ? "" : "is-you"}" x="140" y="104">${lblPax1}</text>
        <text class="route-lbl" x="215" y="174">Pasajero 2</text>
        <text class="route-lbl" x="288" y="280" text-anchor="end">Tu universidad/trabajo</text>
      </svg>
      <figcaption class="home-route-meta">
        <span>${ruta.distanciaKm} km (ida)</span>
        <span>Referencia Taxi privado L ${ruta.uberMediaL}</span>
      </figcaption>
    </figure>`;
}

function renderInicio(root: HTMLElement): void {
  const contenido = getContenidoRol();
  const c = contenido[state.rol];

  root.innerHTML = `
    <section class="home-hero">
      <div class="home-wrap home-hero-grid">
        <div class="home-hero-copy">
          <div class="role-tabs" role="group" aria-label="Selecciona tu rol">
            <button type="button" class="role-seg ${state.rol === "conductor" ? "is-active" : ""}" data-rol="conductor" aria-pressed="${state.rol === "conductor"}">Conductor</button>
            <button type="button" class="role-seg ${state.rol === "pasajero" ? "is-active" : ""}" data-rol="pasajero" aria-pressed="${state.rol === "pasajero"}">Pasajero</button>
          </div>
          <h1 class="home-title">${c.titulo}</h1>
          <p class="home-sub">${c.sub}</p>
          <div class="home-actions">
            <button type="button" class="btn home-cta" data-home-simular>SIMULAR</button>
            ${c.accesos
              .map((a) => `<button type="button" class="btn home-btn-ghost" data-home-go="${a.view}">${a.label}</button>`)
              .join("")}
          </div>
        </div>
        ${renderRutaHeroSvg()}
      </div>
    </section>

    <section class="home-section">
      <div class="home-wrap">
        <h2 class="home-section-title">Beneficios</h2>
        <div class="home-benefits-matrix">
          <h3 class="hbm-head">Para el conductor</h3>
          ${contenido.conductor.beneficios
            .map(
              (b) => `
            <article class="home-benefit">
              <h3>${b.titulo}</h3>
              <p>${b.texto}</p>
            </article>`,
            )
            .join("")}
          <h3 class="hbm-head">Para el pasajero</h3>
          ${contenido.pasajero.beneficios
            .map(
              (b) => `
            <article class="home-benefit">
              <h3>${b.titulo}</h3>
              <p>${b.texto}</p>
            </article>`,
            )
            .join("")}
        </div>
      </div>
    </section>

    <section class="home-section home-section-alt">
      <div class="home-wrap">
        <div class="home-model-header">
          <div>
            <h2 class="home-section-title">Cómo funciona el modelo</h2>
            <p class="home-section-sub">Simulación estocástica Monte Carlo (Law, 2015) aplicada al transporte compartido en Tegucigalpa.</p>
          </div>
          <button type="button" class="btn btn-secondary" data-home-go="escenarios">Ver distribuciones</button>
        </div>
        <ol class="home-steps">
          ${PASOS_MODELO.map(
            (p, i) => `
            <li class="home-step">
              <span class="home-step-num">${i + 1}</span>
              <h3>${p.titulo}</h3>
              <p>${p.texto}</p>
            </li>`,
          ).join("")}
        </ol>
      </div>
    </section>

    <section class="home-cta-band">
      <div class="home-wrap">
        <button type="button" class="btn home-cta" data-home-simular>SIMULAR</button>
      </div>
    </section>
  `;

  root.querySelectorAll<HTMLButtonElement>("[data-rol]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rol = btn.dataset.rol as RolUsuario;
      if (rol === state.rol) return;
      state.rol = rol;
      persistState();
      renderInicio(root);
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-home-simular]").forEach((btn) => {
    btn.addEventListener("click", () => navigate("simulador"));
  });
  root.querySelectorAll<HTMLButtonElement>("[data-home-go]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.homeGo as ViewId));
  });
}

// ============================================================================
// ANIMACION DE EJECUCION (reproduce las corridas reales, en su orden de ejecucion)
// ============================================================================
const ANIM_MS = 1800;
let animFrame = 0;
let terminarAnimacion: (() => void) | null = null;

function prefiereMenosMovimiento(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// Mismos limites de clase que el histograma de runMonteCarlo (10 barras entre el minimo y el maximo)
function clasesHistograma(recs: number[]): { indices: number[]; conteoFinal: number[] } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of recs) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  max = Math.max(min + 5, max);
  const step = (max - min) / 10;
  const indices = recs.map((v) => Math.min(9, Math.floor((v - min) / step)));
  const conteoFinal = new Array<number>(10).fill(0);
  for (const i of indices) conteoFinal[i] += 1;
  return { indices, conteoFinal };
}

function renderProgresoSimulacion(run: NonNullable<typeof ultimaSim>): string {
  const n = run.result.recuperacionesPorCorrida.length;
  return `
    <div class="panel sim-progress">
      <div class="sim-progress-head">
        <span class="sim-spinner" aria-hidden="true"></span>
        <div>
          <h3 class="panel-title" style="margin:0">Ejecutando simulación Monte Carlo</h3>
          <p class="panel-sub" style="margin:0.2rem 0 0">
            Cada corrida simula ${run.input.horizonteDias} jornadas: se sortean los pasajeros, el tráfico,
            la tarifa de Taxi/Uber y el precio del combustible.
          </p>
        </div>
      </div>
      <div class="sim-progress-count" role="status">
        Corrida <strong id="prog-count">0</strong> de ${n.toLocaleString("es-HN")}
      </div>
      <div class="prog-track"><div class="prog-fill" id="prog-fill"></div></div>
      <div class="hist-box prog-hist" aria-hidden="true">
        ${run.result.histogramBins
          .map(
            (b, i) => `
          <div class="hist-col">
            <div class="hist-bar is-core" id="prog-bar-${i}" style="height:0%"></div>
            <span class="hist-lbl">${b.label}</span>
          </div>`,
          )
          .join("")}
      </div>
      <div class="sim-progress-foot">
        <span>Recuperación mediana hasta ahora: <strong id="prog-med">—</strong></span>
        <button type="button" class="text-link" id="btn-skip-anim">Saltar animación</button>
      </div>
    </div>`;
}

function iniciarAnimacionSimulacion(): void {
  const run = ultimaSim;
  if (!run) return;
  const recs = run.result.recuperacionesPorCorrida;
  const n = recs.length;
  const { indices, conteoFinal } = clasesHistograma(recs);
  const maxFinal = Math.max(1, ...conteoFinal);
  const conteo = new Array<number>(10).fill(0);
  let hechas = 0;
  let terminada = false;
  const t0 = performance.now();

  window.cancelAnimationFrame(animFrame);

  const terminar = () => {
    if (terminada) return;
    terminada = true;
    window.cancelAnimationFrame(animFrame);
    terminarAnimacion = null;
    if (!state.simulando) return;
    state.simulando = false;
    showToast(`Simulación ejecutada: ${n.toLocaleString("es-HN")} corridas Monte Carlo`);
    render();
  };
  terminarAnimacion = terminar;

  const frame = (now: number) => {
    // Si el usuario salio del simulador, se cancela sin mas
    if (!state.simulando || state.view !== "simulador") {
      state.simulando = false;
      terminada = true;
      terminarAnimacion = null;
      return;
    }
    const objetivo = Math.min(n, Math.floor(((now - t0) / ANIM_MS) * n));
    while (hechas < objetivo) {
      conteo[indices[hechas]] += 1;
      hechas += 1;
    }

    const countEl = document.getElementById("prog-count");
    if (countEl) countEl.textContent = hechas.toLocaleString("es-HN");
    const fill = document.getElementById("prog-fill");
    if (fill) fill.style.width = `${(hechas / n) * 100}%`;
    for (let i = 0; i < 10; i++) {
      const bar = document.getElementById(`prog-bar-${i}`);
      if (bar) bar.style.height = `${(conteo[i] / maxFinal) * 100}%`;
    }
    const medEl = document.getElementById("prog-med");
    if (medEl && hechas > 0) {
      // Misma formula que el P50 del modelo, aplicada a las corridas completadas
      const parcial = recs.slice(0, hechas).sort((a, b) => a - b);
      medEl.textContent = `${parcial[Math.min(hechas - 1, Math.floor(0.5 * hechas))].toFixed(1)}%`;
    }

    if (hechas >= n) {
      window.setTimeout(terminar, 400);
      return;
    }
    animFrame = window.requestAnimationFrame(frame);
  };
  animFrame = window.requestAnimationFrame(frame);
}

// ============================================================================
// VISTA 1: SIMULADOR PRINCIPAL
// ============================================================================
function renderSimulador(root: HTMLElement): void {
  const veh = getSelectedVehicle();
  const route = getCurrentRouteInfo();
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === state.deptoId) ?? DEPARTAMENTOS_RUTAS[0];
  const precioActual = state.preciosCombustible[veh.combustible_nombre];
  const precioSenBase = COMBUSTIBLES_SEN_2026[veh.combustible_nombre].precioSenDefault;
  const precioCustom = isPriceCustomized(veh.combustible_nombre);
  const franja = FRANJAS_HORARIAS.find((f) => f.id === state.franjaId) ?? FRANJAS_HORARIAS[0];
  const routeUberBase = route.uberMediaL;
  const uberActual = getUberMedia(routeUberBase);
  const uberEditada = uberActual !== routeUberBase;
  const prob2Pct = 100 - state.prob0Pct - state.prob1Pct;
  const kmGalSim = veh.km_gal_ciudad > 0 ? veh.km_gal_ciudad : veh.km_gal_combinado;
  const kmGalEfectivoActual = Number((kmGalSim / franja.moda).toFixed(1));
  const costoKmActual = Number((precioActual / kmGalEfectivoActual).toFixed(2));
  const franjaVuelta = FRANJAS_HORARIAS.find((f) => f.id === state.franjaVueltaId) ?? franja;
  const kmGalEfectivoVuelta = Number((kmGalSim / franjaVuelta.moda).toFixed(1));
  const costoKmVuelta = Number((precioActual / kmGalEfectivoVuelta).toFixed(2));

  // Los resultados muestran la ULTIMA simulacion ejecutada; solo se recalculan con el boton.
  if (!ultimaSim) ejecutarSimulacion();
  const run = ultimaSim!;
  const sim = run.result;
  const pendiente = firmaSimInput(buildSimInput()) !== run.firma;
  const simVeh = run.input.vehiculo;
  const simFranja = FRANJAS_HORARIAS.find((f) => f.id === run.input.franjaId) ?? FRANJAS_HORARIAS[0];
  const simFranjaVuelta = run.input.idaYVuelta
    ? (FRANJAS_HORARIAS.find((f) => f.id === run.input.franjaVueltaId) ?? simFranja)
    : null;
  const simDias = run.input.horizonteDias;
  const corridasTxt = state.iteraciones.toLocaleString("es-HN");
  const esConductor = state.rol === "conductor";
  const fmtL = (n: number) => `L ${n.toLocaleString("es-HN")}`;

  // Respuesta en lenguaje simple. El ingreso promedio es proporcional a la cuota (el gasto no depende de ella),
  // asi que la cuota que cubre el 100% se estima como cuota / (ingreso / gasto).
  const simCuota = run.input.cuotaPasajeroL;
  const ratioRecuperacion = sim.gastoSoloConductorL > 0 ? sim.ingresoCuotasL / sim.gastoSoloConductorL : 0;
  const recuperacionRealPct = Math.round(ratioRecuperacion * 100);
  const cuotaCubre100 = ratioRecuperacion > 0 ? Math.ceil(simCuota / ratioRecuperacion) : null;
  // Viaje de vuelta con cuota propia (si se simuló ida y vuelta)
  const simCuotaV = run.input.idaYVuelta ? (run.input.cuotaVueltaL ?? simCuota) : simCuota;
  const cuotaDistinta = simCuotaV !== simCuota;
  const fmtCuotas = (ida: number, vuelta: number) =>
    cuotaDistinta ? `L ${ida} (ida) y L ${vuelta} (vuelta)` : `L ${ida}`;
  const cuotaTxt = fmtCuotas(simCuota, simCuotaV);
  const cuotaCubre100Txt =
    ratioRecuperacion > 0
      ? fmtCuotas(Math.ceil(simCuota / ratioRecuperacion), Math.ceil(simCuotaV / ratioRecuperacion))
      : "";
  // Un solo modo de simulación: conductor y pasajero se muestran siempre juntos, en cajas separadas.
  const conductorBoxHtml = `
        <p class="answer-main">
          Si cobras <strong>${cuotaTxt}</strong> por viaje,
          ${
            ratioRecuperacion >= 1
              ? `<strong>cubres todo tu gasto en combustible</strong> (las cuotas suman el ${recuperacionRealPct}% de lo que gastas).`
              : `recuperas cerca del <strong>${sim.recuperacionPct}%</strong> de lo que gastas en combustible.`
          }
        </p>
        <p class="answer-sub">
          En 8 de cada 10 simulaciones recuperas entre ${sim.p10Pct}% y ${sim.p90Pct}%.
          Tu gasto en ${simDias} días baja de ${fmtL(sim.gastoSoloConductorL)} a ${fmtL(sim.gastoNetoConductorL)}.
        </p>
        ${
          cuotaCubre100 === null
            ? `<p class="answer-tip">Con estas probabilidades nunca llevas pasajeros, así que no recuperas nada.</p>`
            : ratioRecuperacion < 1
              ? `<p class="answer-tip">Para cubrir el 100% de tu gasto, cobra unos <strong>${cuotaCubre100Txt}</strong> por viaje.</p>`
              : cuotaCubre100 < simCuota
                ? `<p class="answer-tip">Con unos <strong>${cuotaCubre100Txt}</strong> por viaje ya cubrirías tu gasto. Cobrar más que el costo del viaje deja de ser un gasto compartido.</p>`
                : ""
        }`;

  const pasajeroBoxHtml =
    sim.gastoPasajeroEcoFuelL < sim.gastoPasajeroUberL
      ? `
        <p class="answer-main">
          Si tus pasajeros aportan <strong>${cuotaTxt}</strong> por viaje en vez de pagar Taxi/Uber,
          se ahorran cerca de <strong>${fmtL(sim.ahorroPasajeroL)}</strong> en ${simDias} días.
        </p>
        <p class="answer-sub">
          Pagarías ${fmtL(sim.gastoPasajeroEcoFuelL)} en lugar de ${fmtL(sim.gastoPasajeroUberL)}
          (${sim.ahorroPasajeroPct}% menos que Taxi/Uber).
        </p>
        <p class="answer-tip">Además, al compartir el viaje se evitan unos <strong>${sim.co2EvitadoKg} kg de CO₂</strong>.</p>`
      : `
        <p class="answer-main">
          Con una cuota de <strong>${cuotaTxt}</strong> por viaje pagarías igual o más que en Taxi/Uber
          (${fmtL(sim.gastoPasajeroEcoFuelL)} vs. ${fmtL(sim.gastoPasajeroUberL)} en ${simDias} días).
        </p>
        <p class="answer-sub">
          Reduce la cuota por viaje para que el trayecto compartido siga siendo más económico para el pasajero.
        </p>
        <p class="answer-tip">Aun así, al consolidar viajes se evitan unos <strong>${sim.co2EvitadoKg} kg de CO₂</strong>.</p>`;

  // Orden fijo de los indicadores (un solo modo de simulación, ya no depende del rol)
  const kpiOrden = { recuperacion: 1, pasajero: 2, co2: 3, combustible: 4 };

  const vehToneClass =
    veh.combustible_nombre === "Gasolina Superior"
      ? "is-superior"
      : veh.combustible_nombre === "Diésel"
        ? "is-diesel"
        : "";

  const viabText =
    sim.estadoViabilidad === "optimo"
      ? "Cuota equitativa óptima"
      : sim.estadoViabilidad === "viable"
        ? "Cuota viable"
        : "Cuota baja, se sugiere Ajustar";

  const sharedCostPct = sim.gastoSoloConductorL > 0
    ? Math.max(8, Math.round((sim.gastoNetoConductorL / sim.gastoSoloConductorL) * 100))
    : 30;
  const pasEcoPct = sim.gastoPasajeroUberL > 0
    ? Math.max(8, Math.round((sim.gastoPasajeroEcoFuelL / sim.gastoPasajeroUberL) * 100))
    : 32;
  const galCompPct = sim.galonesSoloTotal > 0
    ? Math.max(12, Math.round((sim.galonesCompartidoTotal / sim.galonesSoloTotal) * 100))
    : 56;

  // ---------- Panel izquierdo en 3 pasos (acordeon: un paso abierto a la vez) ----------
  const vehOrig = getVehiculoOriginal(veh.id) ?? veh;
  const vehEditado = estaEditado(veh.id);
  const combCorto = (c: CombustibleNombre) => c.replace("Gasolina ", "");
  const resumenPaso1 = `${veh.marca} ${veh.modelo} (${veh.anio}) · ${kmGalSim} km/gal · ${combCorto(veh.combustible_nombre)}`;
  const resumenPaso2 = `${route.etiqueta} · ${route.distanciaKm} km${state.idaYVuelta ? " · ida y vuelta" : ""}`;
  const resumenPaso3 = state.idaYVuelta
    ? `Ida L ${state.cuotaPasajeroL} · ${franja.corto} · Vuelta L ${state.cuotaVueltaL} · ${franjaVuelta.corto} · ${state.horizonteDias} días`
    : `L ${state.cuotaPasajeroL}/viaje · ${state.horizonteDias} días · ${franja.corto}`;

  const contenidoPaso1 = `
        <div class="field-group">
          <label class="field-label" for="inp-veh-search">Busca tu vehículo</label>
          <input id="inp-veh-search" class="input-ctrl" list="veh-list" autocomplete="off"
            placeholder="Marca, modelo o año (ej. Corolla 2020)" />
          <datalist id="veh-list">
            ${getAllVehicles()
              .map((v) => `<option value="${esc(etiquetaVehiculo(v))}"></option>`)
              .join("")}
          </datalist>
        </div>

        <div class="selected-veh-card ${vehToneClass}">
          <div class="sv-top">
            <div>
              <div class="sv-name">${esc(veh.marca)} ${esc(veh.modelo)} (${veh.anio})</div>
              <div class="sv-specs">
                ${esc(veh.categoria)} · ${veh.motor_litros}L · ${veh.cilindros} cil. · ${esc(veh.transmision)}${veh.esPersonalizado ? " · Personalizado" : ""}${vehEditado ? ` · <strong>Editado</strong>` : ""}
              </div>
            </div>
            <div class="sv-links">
              <button type="button" class="text-link" id="open-edit-veh">Editar ficha</button>
              <button type="button" class="text-link" id="go-catalog">Catálogo</button>
              <button type="button" class="text-link" id="go-add-veh">+ Nuevo</button>
            </div>
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="inp-kmgal">
              Rendimiento en ciudad (km/gal)
              ${info("Kilómetros que recorre el carro con un galón en ciudad. La simulación lo reduce según el tráfico de la franja horaria.")}
            </label>
            <input id="inp-kmgal" type="number" step="0.1" min="3" max="150" class="input-ctrl" value="${kmGalSim}" />
          </div>
          <div>
            <label class="field-label" for="sel-comb">Combustible</label>
            <select id="sel-comb" class="select-ctrl">
              ${VALID_FUELS
                .map((c) => `<option value="${c}" ${c === veh.combustible_nombre ? "selected" : ""}>${esc(c)}</option>`)
                .join("")}
            </select>
          </div>
        </div>
        <p class="field-hint veh-edit-hint">
          ${
            veh.esPersonalizado
              ? `Vehículo guardado localmente en tu navegador (localStorage). Usa «Editar ficha» para cambiar cualquier dato.`
              : vehEditado
                ? `Editado localmente en tu navegador (base original: ${vehOrig.km_gal_ciudad} km/gal · ${esc(vehOrig.combustible_nombre)}).
                   <button type="button" class="text-link" id="btn-restore-veh">Restaurar original</button>`
                : `Valor de referencia (${esc(vehOrig.fuente)}). Se puede editar la información.`
          }
        </p>

        <!-- Precio del combustible editable (si subio esta semana) -->
        <div class="fuel-price-box ${precioCustom ? "is-custom" : ""}">
          <div class="field-label-row">
            <label class="field-label" for="inp-fuel-price">Precio ${esc(veh.combustible_nombre)}</label>
            ${
              precioCustom
                ? `<button type="button" class="text-link" id="btn-reset-sen">Restablecer SEN (L ${precioSenBase.toFixed(2)})</button>`
                : `<span class="badge badge-emerald">Referencia SEN 2026</span>`
            }
          </div>
          <div class="price-input-row">
            <span class="price-prefix">L</span>
            <input id="inp-fuel-price" type="number" step="0.05" min="50" max="200" class="input-ctrl" value="${precioActual.toFixed(2)}" />
            <span class="price-unit">/ galón</span>
          </div>
        </div>`;

  const contenidoPaso2 = `
        <div class="route-box">
          <div class="field-label-row">
            <span class="field-label">Selector de trayecto</span>
            <div class="route-mode-tabs">
              <button type="button" class="mini-seg ${state.routeMode === "lugares" ? "is-active" : ""}" data-rmode="lugares">Por lugares</button>
              <button type="button" class="mini-seg ${state.routeMode === "manual" ? "is-active" : ""}" data-rmode="manual">Km manual</button>
            </div>
          </div>

          <div class="field-group" style="margin-bottom:0.65rem">
            <label class="field-label" for="sel-depto">Departamento</label>
            <select id="sel-depto" class="select-ctrl">
              ${DEPARTAMENTOS_RUTAS.map(
                (d) =>
                  `<option value="${d.id}" ${d.id === state.deptoId ? "selected" : ""} ${!d.disponible ? "disabled" : ""}>
                    ${esc(d.nombre)} (${esc(d.ciudadPrincipal)}) — ${esc(d.etiquetaEstado)}
                  </option>`,
              ).join("")}
            </select>
          </div>

          ${
            state.routeMode === "lugares" && depto.disponible
              ? `
                <div class="two-col-inputs">
                  <div>
                    <label class="field-label" for="sel-origen">Origen</label>
                    <select id="sel-origen" class="select-ctrl">
                      ${depto.lugares
                        .map(
                          (l) =>
                            `<option value="${l.id}" ${l.id === state.origenId ? "selected" : ""}>${esc(l.nombre)}</option>`,
                        )
                        .join("")}
                    </select>
                  </div>
                  <div>
                    <label class="field-label" for="sel-destino">Destino</label>
                    <select id="sel-destino" class="select-ctrl">
                      ${depto.lugares
                        .map(
                          (l) =>
                            `<option value="${l.id}" ${l.id === state.destinoId ? "selected" : ""}>${esc(l.nombre)}</option>`,
                        )
                        .join("")}
                    </select>
                  </div>
                </div>
                <span class="field-label" style="margin-top:0.7rem;display:block">Rutas frecuentes</span>
                <div class="quick-routes" style="margin-top:0.3rem">
                  ${depto.rutasRapidas
                    .map(
                      (r) =>
                        `<button type="button" class="quick-chip ${r.origenId === state.origenId && r.destinoId === state.destinoId ? "is-active" : ""}" data-qroute="${r.id}">${esc(r.etiqueta)} (${r.distanciaKm} km)</button>`,
                    )
                    .join("")}
                </div>
                <p class="field-hint">
                  Distancia estimada: <strong>${route.distanciaKm} km</strong> solo ida (${state.idaYVuelta ? `${(route.distanciaKm * 2).toFixed(1)} km ida y vuelta` : "solo ida"}) · Ref. Taxi L ${uberActual}${uberEditada ? " (editada)" : ""}
                </p>
              `
              : `
                <div>
                  <label class="field-label" for="inp-dist-manual">Distancia del trayecto solo ida (km)</label>
                  <input id="inp-dist-manual" type="number" step="0.5" min="1" max="80" class="input-ctrl" value="${state.distanciaManualKm}" />
                  <p class="field-hint">
                    Útil para zonas o municipios aún no listados · ${state.idaYVuelta ? `${(route.distanciaKm * 2).toFixed(1)} km ida y vuelta` : `${route.distanciaKm} km solo ida`} · Ref. Taxi L ${uberActual}${uberEditada ? " (editada)" : ""}
                  </p>
                </div>
              `
          }
        </div>

        <div class="field-group">
          <label class="field-label" style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
            <input id="chk-roundtrip" type="checkbox" ${state.idaYVuelta ? "checked" : ""} />
            <span>Incluir viaje de ida y vuelta cada jornada</span>
          </label>
        </div>`;

  const chipsFranja = (attr: string, activaId: string) =>
    FRANJAS_HORARIAS.map(
      (f) =>
        `<button type="button" class="horario-chip ${f.id === activaId ? "is-active" : ""}" ${attr}="${f.id}">${esc(f.corto)}</button>`,
    ).join("");
  const infoCuota = info("Lo que cada pasajero aporta al conductor por cada viaje para compartir el gasto de combustible.");
  const infoFranja = info("Horario en que haces el viaje. Define cuánto tráfico hay (distribución triangular) y el recargo de Taxi/Uber.");
  const inputDias = `
          <div>
            <label class="field-label" for="inp-dias">
              Días a simular
              ${info("Jornadas de viaje que abarca cada corrida. 20 equivale aproximadamente a un mes laboral.", "der")}
            </label>
            <input id="inp-dias" type="number" step="1" min="5" max="60" class="input-ctrl" value="${state.horizonteDias}" />
          </div>`;
  const lblCuota = esConductor ? "Cuota que cobras (L/viaje)" : "Cuota sugerida (L/viaje)";

  const contenidoPaso3 = state.idaYVuelta
    ? `
        <div class="two-col-inputs field-group">
          ${inputDias}
        </div>

        <div class="trip-leg">
          <span class="trip-leg-title">Ida</span>
          <div class="field-group">
            <label class="field-label" for="inp-cuota">${lblCuota} ${infoCuota}</label>
            <input id="inp-cuota" type="number" step="1" min="10" max="300" class="input-ctrl" value="${state.cuotaPasajeroL}" />
          </div>
          <div class="field-group">
            <span class="field-label">Franja horaria habitual ${infoFranja}</span>
            <div class="chip-grid">${chipsFranja("data-franja", state.franjaId)}</div>
            <p class="field-hint">${esc(franja.nombre)} · Rendimiento efectivo estimado: <strong>${kmGalEfectivoActual} km/gal</strong> (L ${costoKmActual}/km)</p>
          </div>
        </div>

        <div class="trip-leg">
          <span class="trip-leg-title">Vuelta</span>
          <div class="field-group">
            <label class="field-label" for="inp-cuota-vuelta">${lblCuota} ${infoCuota}</label>
            <input id="inp-cuota-vuelta" type="number" step="1" min="10" max="300" class="input-ctrl" value="${state.cuotaVueltaL}" />
          </div>
          <div class="field-group">
            <span class="field-label">Franja horaria habitual ${infoFranja}</span>
            <div class="chip-grid">${chipsFranja("data-franja-vuelta", state.franjaVueltaId)}</div>
            <p class="field-hint">${esc(franjaVuelta.nombre)} · Rendimiento efectivo estimado: <strong>${kmGalEfectivoVuelta} km/gal</strong> (L ${costoKmVuelta}/km)</p>
          </div>
        </div>

`
    : `
        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="inp-cuota">${lblCuota} ${infoCuota}</label>
            <input id="inp-cuota" type="number" step="1" min="10" max="300" class="input-ctrl" value="${state.cuotaPasajeroL}" />
          </div>
          ${inputDias}
        </div>

        <!-- Franja horaria -->
        <div class="field-group">
          <span class="field-label">Franja horaria habitual ${infoFranja}</span>
          <div class="chip-grid">${chipsFranja("data-franja", state.franjaId)}</div>
          <p class="field-hint">${esc(franja.nombre)} · Rendimiento efectivo estimado: <strong>${kmGalEfectivoActual} km/gal</strong> (L ${costoKmActual}/km)</p>
        </div>

`;
  const contenidoAvanzado = `
        <!-- Parametros avanzados del modelo (antes fijos en el codigo) -->
        <details class="route-box adv-box" id="adv-box" ${state.avanzadoAbierto ? "open" : ""}>
          <summary class="adv-summary">
            <span class="field-label" style="margin:0">Parámetros avanzados del modelo</span>
            <span class="adv-summary-hint">Pasajeros, tarifa Taxi, viaje evitado y corridas</span>
          </summary>

          <div class="adv-body">
            <div class="field-group">
              <span class="field-label">
                Probabilidad de pasajeros por jornada
                ${info("Probabilidad de que en una jornada coincidan contigo 0, 1 o 2 pasajeros de tu misma ruta.")}
              </span>
              <div class="adv-prob-grid">
                <div>
                  <label class="adv-mini-lbl" for="inp-prob0">0 pasajeros (%)</label>
                  <input id="inp-prob0" type="number" step="1" min="0" max="100" class="input-ctrl" value="${state.prob0Pct}" />
                </div>
                <div>
                  <label class="adv-mini-lbl" for="inp-prob1">1 pasajero (%)</label>
                  <input id="inp-prob1" type="number" step="1" min="0" max="100" class="input-ctrl" value="${state.prob1Pct}" />
                </div>
                <div>
                  <span class="adv-mini-lbl">2 pasajeros (%)</span>
                  <div class="adv-readonly">${prob2Pct}</div>
                </div>
              </div>
              <p class="field-hint">Distribución discreta. «2 pasajeros» se calcula para que la suma sea 100%.</p>
            </div>

            <div class="field-group">
              <div class="field-label-row">
                <label class="field-label" for="inp-uber">
                  Tarifa media Taxi/Uber (L/viaje)
                  ${info("Lo que normalmente cuesta este trayecto en Taxi/Uber. Sirve para calcular cuánto ahorra el pasajero.")}
                </label>
                ${uberEditada ? `<button type="button" class="text-link" id="btn-reset-uber">Restablecer ruta (L ${routeUberBase})</button>` : ""}
              </div>
              <input id="inp-uber" type="number" step="5" min="50" max="600" class="input-ctrl" value="${uberActual}" />
              <p class="field-hint">Referencia de la ruta. Se le suma el recargo de la franja (${esc(franja.corto)} +${Math.round(franja.recargoUberPct * 100)}%) y una variación aleatoria (σ L ${UBER_SIGMA_L}).</p>
            </div>

            <div class="two-col-inputs field-group">
              <div>
                <label class="field-label" for="inp-evitado">
                  Viaje evitado (%)
                  ${info("Por cada pasajero que va contigo, se evita esta fracción del combustible de un viaje individual. Se usa para los galones ahorrados y el CO₂.")}
                </label>
                <input id="inp-evitado" type="number" step="1" min="0" max="100" class="input-ctrl" value="${state.factorEvitadoPct}" />
              </div>
              <div>
                <label class="field-label" for="inp-iter">
                  Número de corridas
                  ${info("Cada corrida simula el periodo completo con valores aleatorios distintos. Más corridas = resultados más estables.", "der")}
                </label>
                <input id="inp-iter" type="number" step="100" min="100" max="10000" class="input-ctrl" value="${state.iteraciones}" />
              </div>
            </div>
          </div>
        </details>`;

  const pasos = [
    { n: 1 as const, titulo: "Tu vehículo", resumen: resumenPaso1, contenido: contenidoPaso1 },
    { n: 2 as const, titulo: "Tu trayecto", resumen: resumenPaso2, contenido: contenidoPaso2 },
    { n: 3 as const, titulo: "Cuota y horario", resumen: resumenPaso3, contenido: contenidoPaso3 + contenidoAvanzado },
  ];
  const pasosHtml = pasos
    .map((p, i) => {
      const abierto = state.pasoAbierto === p.n;
      const sig = pasos[i + 1];
      return `
      <section class="step ${abierto ? "is-open" : ""}">
        <button type="button" class="step-head" data-step="${p.n}" aria-expanded="${abierto}">
          <span class="step-num">${p.n}</span>
          <span class="step-head-text">
            <span class="step-title">${p.titulo}</span>
            ${abierto ? "" : `<span class="step-summary">${esc(p.resumen)}</span>`}
          </span>
          <span class="step-chevron" aria-hidden="true"></span>
        </button>
        ${
          abierto
            ? `<div class="step-body">
                ${p.contenido}
                ${sig ? `<button type="button" class="btn btn-secondary btn-full step-next" data-step-next="${sig.n}">Siguiente: ${sig.titulo} </button>` : ""}
              </div>`
            : ""
        }
      </section>`;
    })
    .join("");

  root.innerHTML = `
    <div class="sim-split">
      <!-- RAIL IZQUIERDO: CONFIGURACIÓN EN 3 PASOS -->
      <aside class="panel sim-panel">
        <h2 class="panel-title">Configura tu simulación</h2>
        <p class="panel-sub">
          Completa los 3 pasos y presiona 'Ejecutar simulación'.
          
        </p>

        <div class="steps">${pasosHtml}</div>

        <div class="run-box ${pendiente ? "is-pending" : ""}">
          ${
            state.simulando
              ? `<p class="run-note">Simulando…</p>`
              : pendiente
                ? `<p class="run-note is-pending">Cambiaste parámetros. Ejecuta la simulación para actualizar los resultados.</p>`
                : `<p class="run-note">Última ejecución ${esc(run.hora)}</p>`
          }
          <button type="button" class="btn btn-primary btn-full run-btn" id="btn-rerun" ${state.simulando ? "disabled" : ""}>
            ${state.simulando ? "Simulando…" : `Ejecutar simulación`}
          </button>
        </div>
      </aside>

      <!-- ÁREA DERECHA: RESULTADOS -->
      <section class="results-stack ${pendiente && !state.simulando ? "is-stale" : ""} ${state.simulando ? "is-running" : ""}">
        ${state.simulando ? renderProgresoSimulacion(run) : ""}
        ${
          pendiente && !state.simulando
            ? `<div class="stale-banner" role="status">
                <span>Estos resultados son de la última simulación (${esc(run.hora)}). Cambiaste parámetros desde entonces.</span>
                <button type="button" class="btn btn-primary" id="btn-rerun-banner">Ejecutar simulación</button>
              </div>`
            : ""
        }
        <!-- Respuesta principal en lenguaje simple: conductor y pasajero, misma simulación, siempre juntos -->
        <div class="answer-grid">
          <div class="answer-card">
            <span class="answer-eyebrow">Como conductor</span>
            ${conductorBoxHtml}
          </div>
          <div class="answer-card">
            <span class="answer-eyebrow">Como pasajero</span>
            ${pasajeroBoxHtml}
          </div>
        </div>
        <div class="answer-actions">
          <button type="button" class="btn btn-secondary" id="go-comparar">Comparar con otros vehículos</button>
        </div>

        <div class="res-header">
          <div>
            <h1 class="res-title">${esc(run.etiqueta)}</h1>
            <p class="res-sub">
              Promedio tras ${sim.iteraciones.toLocaleString("es-HN")} corridas Monte Carlo (${simDias} jornadas · ${esc(simVeh.marca)} ${esc(simVeh.modelo)} ${simVeh.anio} · L ${run.input.precioCombustibleL.toFixed(2)}/gal)
            </p>
          </div>
          <div class="res-badges">
            <span class="badge ${fuelBadgeClass(simVeh.combustible_nombre)}">${esc(simVeh.combustible_nombre)}</span>
            <span class="badge badge-lime">${esc(viabText)}</span>
            <span class="badge badge-amber">${simFranjaVuelta ? "Ida: " : ""}${esc(simFranja.etiquetaTrafico)}</span>
            ${simFranjaVuelta ? `<span class="badge badge-amber">Vuelta: ${esc(simFranjaVuelta.etiquetaTrafico)}</span>` : ""}
          </div>
        </div>

        <div class="detail-box" id="detail-box">
          <div class="detail-body">
        <!-- 4 KPI Cards -->
        <div class="kpi-grid">
          <article class="kpi-card" style="order:${kpiOrden.recuperacion}">
            <span class="kpi-lbl">Recuperación del conductor ${info("Porcentaje del gasto en combustible del conductor que cubren las cuotas de los pasajeros.")}</span>
            <strong class="kpi-val">${sim.recuperacionPct}%</strong>
            <span class="kpi-delta">+L ${sim.ingresoCuotasL.toLocaleString("es-HN")} recibidos</span>
            <span class="kpi-sub">Gasto baja de L ${sim.gastoSoloConductorL.toLocaleString("es-HN")} a L ${sim.gastoNetoConductorL.toLocaleString("es-HN")}</span>
          </article>

          <article class="kpi-card" style="order:${kpiOrden.combustible}">
            <span class="kpi-lbl">Combustible ahorrado</span>
            <strong class="kpi-val">${sim.galonesAhorrados} gal</strong>
            <span class="kpi-delta">-${sim.galonesSoloTotal > 0 ? Math.round((sim.galonesAhorrados / sim.galonesSoloTotal) * 100) : 0}% consumo</span>
            <span class="kpi-sub">Al consolidar viajes individuales</span>
          </article>

          <article class="kpi-card" style="order:${kpiOrden.pasajero}">
            <span class="kpi-lbl">Ahorro neto por pasajero</span>
            <strong class="kpi-val">L ${sim.ahorroPasajeroL.toLocaleString("es-HN")}</strong>
            <span class="kpi-delta">-${sim.ahorroPasajeroPct}% vs. Taxi / Uber</span>
            <span class="kpi-sub">${
              simFranjaVuelta && (cuotaDistinta || simFranjaVuelta.id !== simFranja.id)
                ? `Ida L ${simCuota} vs. L ${Math.round(run.input.uberMediaL * (1 + simFranja.recargoUberPct))} · Vuelta L ${simCuotaV} vs. L ${Math.round(run.input.uberMediaL * (1 + simFranjaVuelta.recargoUberPct))}`
                : `Cuota L ${simCuota} vs. media L ${Math.round(run.input.uberMediaL * (1 + simFranja.recargoUberPct))}`
            }</span>
          </article>

          <article class="kpi-card" style="order:${kpiOrden.co2}">
            <span class="kpi-lbl">Reducción de CO₂</span>
            <strong class="kpi-val">${sim.co2EvitadoKg} kg</strong>
            <span class="kpi-delta">Factor EPA 2024</span>
            <span class="kpi-sub">${sim.factorCo2Epa} kg CO₂/gal (${esc(simVeh.combustible_nombre)})</span>
          </article>
        </div>

        <!-- Comparación + Histograma Monte Carlo -->
        <div class="charts-grid">
          <div class="panel">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:1rem;flex-wrap:wrap">
              <h3 class="panel-title" style="margin:0">Escenario base vs. viaje compartido</h3>
              <div style="display:flex;gap:0.8rem;font-size:0.74rem;color:var(--ink-secondary)">
                <span><strong style="color:var(--accent-solo)">●</strong> Individual</span>
                <span><strong style="color:var(--brand-forest)">●</strong> Compartido</span>
              </div>
            </div>
            <p class="panel-sub compare-legend">
              <strong style="color:var(--accent-solo)">Individual:</strong> el conductor viaja solo y paga todo su combustible.<br>
              <strong style="color:var(--brand-forest)">Compartido:</strong> viajan juntos y el pasajero le aporta la cuota al conductor.
            </p>

            <div class="bar-group">
              <div class="bar-head">
                <strong>Gasto del conductor (${simDias} días)</strong>
                <span class="bar-save">Ahorra L ${sim.ingresoCuotasL.toLocaleString("es-HN")} (-${sim.recuperacionPct}%)</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-solo" style="width:100%"></div></div>
                <span class="bar-val">L ${sim.gastoSoloConductorL.toLocaleString("es-HN")}</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-shared" style="width:${sharedCostPct}%"></div></div>
                <span class="bar-val">L ${sim.gastoNetoConductorL.toLocaleString("es-HN")}</span>
              </div>
            </div>

            <div class="bar-group">
              <div class="bar-head">
                <strong>Gasto por pasajero (${simDias} días)</strong>
                <span class="bar-save">Ahorra L ${sim.ahorroPasajeroL.toLocaleString("es-HN")} (-${sim.ahorroPasajeroPct}%)</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-solo" style="width:100%"></div></div>
                <span class="bar-val">L ${sim.gastoPasajeroUberL.toLocaleString("es-HN")} Uber</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-shared" style="width:${pasEcoPct}%"></div></div>
                <span class="bar-val">L ${sim.gastoPasajeroEcoFuelL.toLocaleString("es-HN")}</span>
              </div>
            </div>

            <div class="bar-group">
              <div class="bar-head">
                <strong>Consumo total de combustible</strong>
                <span class="bar-save">-${sim.galonesAhorrados} galones</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-solo" style="width:100%"></div></div>
                <span class="bar-val">${sim.galonesSoloTotal} gal</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-shared" style="width:${galCompPct}%"></div></div>
                <span class="bar-val">${sim.galonesCompartidoTotal} gal</span>
              </div>
            </div>
          </div>

          <div class="panel">
            <h3 class="panel-title">
              Distribución Monte Carlo (${sim.iteraciones.toLocaleString("es-HN")} corridas)
              ${info("Cada barra cuenta cuántas corridas terminaron con ese porcentaje de recuperación. Las barras oscuras están entre P10 y P90.", "der")}
            </h3>
            <p class="panel-sub" style="margin-bottom:0.4rem">
              Rango de recuperación mensual variando pasajeros (0–2), congestión vial y ajuste semanal SEN.
            </p>
            <div class="hist-box">
              ${sim.histogramBins
                .map(
                  (b) => `
                  <div class="hist-col" title="${b.count} corridas alrededor de ${b.label}">
                    <div class="hist-bar ${b.inCore ? "is-core" : ""}" style="height:${b.pctHeight}%"></div>
                    <span class="hist-lbl">${b.label}</span>
                  </div>`,
                )
                .join("")}
            </div>
            <div class="pct-grid">
              <div class="pct-box">
                <span>P10 Conservador ${info("El 10% de las corridas quedó por debajo de este valor: un periodo desfavorable.")}</span>
                <strong>${sim.p10Pct}%</strong>
              </div>
              <div class="pct-box is-median">
                <span>P50 Mediana ${info("La mitad de las corridas quedó por debajo y la mitad por encima: el resultado típico.")}</span>
                <strong>${sim.p50Pct}%</strong>
              </div>
              <div class="pct-box">
                <span>P90 Óptimo ${info("Solo el 10% de las corridas superó este valor: un periodo favorable.", "der")}</span>
                <strong>${sim.p90Pct}%</strong>
              </div>
            </div>
          </div>
        </div>

            <p class="detail-model-link">
              ¿De dónde salen estos números?
              <button type="button" class="text-link" data-go-modelo>Ver cómo funciona el modelo</button>
            </p>
          </div>
        </div>

        <!-- Aviso normativo -->
        <div class="legal-strip">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="flex-shrink:0">
            <path d="M12 3L4 6.5V12C4 16.8 7.4 20.9 12 22C16.6 20.9 20 16.8 20 12V6.5L12 3Z" stroke="#0D6E4F" stroke-width="1.8" stroke-linejoin="round" />
            <path d="M9 12L11 14L15.5 9.5" stroke="#0D6E4F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>
            <strong>Alcance normativo:</strong> Simulador de carpooling privado de gastos compartidos
            diferenciado del transporte público remunerado (Ley de Transporte Terrestre de Honduras, Decreto 155-2015).
            Factores de emisión: EPA (2024).
          </span>
        </div>
      </section>
    </div>
  `;

  // Event listeners del Simulador
  document.getElementById("open-edit-veh")?.addEventListener("click", () => openVehicleEditor(veh.id));
  document.getElementById("go-catalog")?.addEventListener("click", () => navigate("catalogo"));
  document.getElementById("go-add-veh")?.addEventListener("click", () => navigate("agregar"));

  root.querySelectorAll<HTMLButtonElement>("[data-rmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.routeMode = btn.dataset.rmode as "lugares" | "manual";
      persistState();
      render();
    });
  });

  document.getElementById("sel-depto")?.addEventListener("change", (ev) => {
    const newId = (ev.target as HTMLSelectElement).value;
    state.deptoId = newId;
    const d = DEPARTAMENTOS_RUTAS.find((x) => x.id === newId);
    if (d && d.lugares.length >= 2) {
      state.origenId = d.rutasRapidas[0]?.origenId ?? d.lugares[0].id;
      state.destinoId = d.rutasRapidas[0]?.destinoId ?? d.lugares[1].id;
    }
    persistState();
    render();
  });

  document.getElementById("sel-origen")?.addEventListener("change", (ev) => {
    const nextOrigen = (ev.target as HTMLSelectElement).value;
    if (nextOrigen === state.destinoId) state.destinoId = state.origenId;
    state.origenId = nextOrigen;
    persistState();
    render();
  });
  document.getElementById("sel-destino")?.addEventListener("change", (ev) => {
    const nextDestino = (ev.target as HTMLSelectElement).value;
    if (nextDestino === state.origenId) state.origenId = state.destinoId;
    state.destinoId = nextDestino;
    persistState();
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-qroute]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = depto.rutasRapidas.find((x) => x.id === btn.dataset.qroute);
      if (r) {
        state.origenId = r.origenId;
        state.destinoId = r.destinoId;
        persistState();
        render();
      }
    });
  });

  document.getElementById("inp-dist-manual")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(val) && val >= 1 && val <= 80) {
      state.distanciaManualKm = Math.round(val * 10) / 10;
      persistState();
    } else {
      showToast("La distancia debe estar entre 1 y 80 km");
    }
    render();
  });

  document.getElementById("inp-fuel-price")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(val) && val >= 50 && val <= 200) {
      state.preciosCombustible[veh.combustible_nombre] = Math.round(val * 100) / 100;
      persistState();
      showToast(`Precio de ${veh.combustible_nombre} actualizado a L ${val.toFixed(2)}/gal`);
    } else {
      showToast("El precio del combustible debe estar entre L 50 y L 200");
    }
    render();
  });

  document.getElementById("btn-reset-sen")?.addEventListener("click", () => {
    state.preciosCombustible[veh.combustible_nombre] = precioSenBase;
    persistState();
    showToast(`Precio SEN restablecido (L ${precioSenBase.toFixed(2)}/gal)`);
    render();
  });

  document.getElementById("inp-cuota")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    if (Number.isFinite(val) && val >= 10 && val <= 300) {
      state.cuotaPasajeroL = val;
      persistState();
    } else {
      showToast("La cuota debe estar entre L 10 y L 300");
    }
    render();
  });

  document.getElementById("inp-dias")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    if (Number.isFinite(val) && val >= 5 && val <= 60) {
      state.horizonteDias = val;
      persistState();
    } else {
      showToast("Los días a simular deben estar entre 5 y 60");
    }
    render();
  });

  document.getElementById("chk-roundtrip")?.addEventListener("change", (ev) => {
    state.idaYVuelta = (ev.target as HTMLInputElement).checked;
    persistState();
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-franja-vuelta]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.franjaVueltaId = btn.dataset.franjaVuelta!;
      persistState();
      render();
    });
  });

  document.getElementById("inp-cuota-vuelta")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    if (Number.isFinite(val) && val >= 10 && val <= 300) {
      state.cuotaVueltaL = val;
      persistState();
    } else {
      showToast("La cuota debe estar entre L 10 y L 300");
    }
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-franja]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.franjaId = btn.dataset.franja!;
      persistState();
      render();
    });
  });


  // Parametros avanzados: solo actualizan el estado; los resultados cambian al ejecutar.
  document.getElementById("adv-box")?.addEventListener("toggle", (ev) => {
    state.avanzadoAbierto = (ev.currentTarget as HTMLDetailsElement).open;
  });

  const onProbChange = () => {
    const p0 = Math.round(Number((document.getElementById("inp-prob0") as HTMLInputElement).value));
    const p1 = Math.round(Number((document.getElementById("inp-prob1") as HTMLInputElement).value));
    if (!Number.isFinite(p0) || !Number.isFinite(p1) || p0 < 0 || p1 < 0 || p0 + p1 > 100) {
      showToast("Las probabilidades de 0 y 1 pasajero deben sumar como máximo 100%");
      render();
      return;
    }
    state.prob0Pct = p0;
    state.prob1Pct = p1;
    persistState();
    render();
  };
  document.getElementById("inp-prob0")?.addEventListener("change", onProbChange);
  document.getElementById("inp-prob1")?.addEventListener("change", onProbChange);

  document.getElementById("inp-uber")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    const clave = claveRutaActual();
    if (Number.isFinite(val) && val >= 50 && val <= 600) {
      if (val === routeUberBase) delete state.uberOverrides[clave];
      else state.uberOverrides[clave] = val;
      persistState();
    } else {
      showToast("La tarifa media debe estar entre L 50 y L 600");
    }
    render();
  });
  document.getElementById("btn-reset-uber")?.addEventListener("click", () => {
    delete state.uberOverrides[claveRutaActual()];
    persistState();
    render();
  });

  document.getElementById("inp-evitado")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    if (Number.isFinite(val) && val >= 0 && val <= 100) {
      state.factorEvitadoPct = val;
      persistState();
    } else {
      showToast("El viaje evitado debe estar entre 0% y 100%");
    }
    render();
  });

  document.getElementById("inp-iter")?.addEventListener("change", (ev) => {
    const val = Math.round(Number((ev.target as HTMLInputElement).value));
    if (Number.isFinite(val) && val >= 100 && val <= 10000) {
      state.iteraciones = val;
      persistState();
    } else {
      showToast("El número de corridas debe estar entre 100 y 10,000");
    }
    render();
  });

  const onEjecutar = () => {
    if (state.simulando) return;
    ejecutarSimulacion();
    if (prefiereMenosMovimiento()) {
      showToast(`Simulación ejecutada: ${state.iteraciones.toLocaleString("es-HN")} corridas Monte Carlo`);
      render();
      return;
    }
    state.simulando = true;
    render();
    document.querySelector(".results-stack")?.scrollIntoView({ behavior: "smooth", block: "start" });
    iniciarAnimacionSimulacion();
  };
  document.getElementById("btn-rerun")?.addEventListener("click", onEjecutar);
  document.getElementById("btn-rerun-banner")?.addEventListener("click", onEjecutar);
  document.getElementById("btn-skip-anim")?.addEventListener("click", () => terminarAnimacion?.());

  root.querySelectorAll<HTMLButtonElement>("[data-go-modelo]").forEach((b) => {
    b.addEventListener("click", () => navigate("escenarios"));
  });

  document.getElementById("go-comparar")?.addEventListener("click", () => {
    // La comparacion arranca con el vehiculo y las condiciones del simulador
    prepararComparacionDesdeSimulador(veh.id);
    navigate("comparar");
  });

  // Pasos del panel (acordeon)
  root.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pasoAbierto = Number(btn.dataset.step) as 1 | 2 | 3;
      render();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-step-next]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pasoAbierto = Number(btn.dataset.stepNext) as 1 | 2 | 3;
      render();
    });
  });

  // Paso 1: buscar, editar y restaurar el vehiculo
  const vehSearch = document.getElementById("inp-veh-search") as HTMLInputElement | null;
  vehSearch?.addEventListener("change", () => {
    if (!vehSearch.value.trim()) return;
    const encontrado = buscarVehiculo(vehSearch.value);
    if (encontrado) {
      state.vehiculoId = encontrado.id;
      persistState();
      showToast(`Vehículo seleccionado: ${etiquetaVehiculo(encontrado)}`);
      render();
    } else {
      showToast("Elige un vehículo de la lista, o búscalo en el catálogo");
    }
  });

  document.getElementById("inp-kmgal")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (Number.isFinite(val) && val >= 3 && val <= 150) {
      setVehOverride(veh.id, { km_gal_ciudad: Math.round(val * 100) / 100 });
    } else {
      showToast("El rendimiento debe estar entre 3 y 150 km/gal");
    }
    render();
  });
  document.getElementById("sel-comb")?.addEventListener("change", (ev) => {
    setVehOverride(veh.id, { combustible_nombre: (ev.target as HTMLSelectElement).value as CombustibleNombre });
    render();
  });
  document.getElementById("btn-restore-veh")?.addEventListener("click", () => {
    restoreVehiculoBase(veh.id);
    showToast("Valores originales del vehículo restaurados");
    render();
  });
}

// ============================================================================
// MODAL DE EDICIÓN COMPLETA DE VEHÍCULO (persiste solo en localStorage)
// ============================================================================
function openVehicleEditor(id: number): void {
  state.editModalVehId = id;
  state.confirmDeleteVehId = null;
  renderVehicleEditModal();
}

function closeVehicleEditor(): void {
  state.editModalVehId = null;
  state.confirmDeleteVehId = null;
  renderVehicleEditModal();
}

function renderVehicleEditModal(): void {
  const modalRoot = document.getElementById("modal-root");
  if (!modalRoot) return;
  if (state.editModalVehId === null) {
    modalRoot.innerHTML = "";
    return;
  }

  const veh = getAllVehicles().find((v) => v.id === state.editModalVehId);
  if (!veh) {
    state.editModalVehId = null;
    modalRoot.innerHTML = "";
    return;
  }

  const esBase = !veh.esPersonalizado;
  const orig = getVehiculoOriginal(veh.id) ?? veh;
  const editado = esBase && estaEditado(veh.id);
  const confirmDel = !esBase && state.confirmDeleteVehId === veh.id;

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="veh-modal-backdrop" role="presentation">
      <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-veh-title">
        <div class="modal-head">
          <div>
            <h2 class="panel-title" id="edit-veh-title" style="margin:0">Editar vehículo</h2>
            <p class="panel-sub" style="margin:0.15rem 0 0">${esc(etiquetaVehiculo(veh))}</p>
          </div>
          <button type="button" class="modal-close" id="em-close" aria-label="Cerrar ventana">×</button>
        </div>

        <div class="modal-storage-note ${esBase ? "is-base" : "is-custom"}">
          ${
            esBase
              ? `<strong>Guardado local (localStorage):</strong> tus cambios se guardan solo en este navegador. La ficha base (${esc(orig.marca)} ${esc(orig.modelo)} ${orig.anio} · ${esc(orig.fuente)}) no se modifica para otros usuarios.`
              : `<strong>Vehículo personalizado (localStorage):</strong> guardado localmente en tu navegador sin alterar la base compartida.`
          }
        </div>

        <form id="edit-veh-form" class="modal-form">
          <div class="two-col-inputs field-group">
            <div>
              <label class="field-label" for="em-marca">Marca *</label>
              <input id="em-marca" type="text" class="input-ctrl" value="${esc(veh.marca)}" required />
            </div>
            <div>
              <label class="field-label" for="em-modelo">Modelo *</label>
              <input id="em-modelo" type="text" class="input-ctrl" value="${esc(veh.modelo)}" required />
            </div>
          </div>

          <div class="two-col-inputs field-group">
            <div>
              <label class="field-label" for="em-anio">Año *</label>
              <input id="em-anio" type="number" min="1985" max="2027" step="1" class="input-ctrl" value="${veh.anio}" required />
            </div>
            <div>
              <label class="field-label" for="em-cat">Categoría *</label>
              <select id="em-cat" class="select-ctrl">
                ${VALID_CATEGORIES.map(
                  (c) => `<option value="${c}" ${c === veh.categoria ? "selected" : ""}>${esc(c)}</option>`,
                ).join("")}
              </select>
            </div>
          </div>

          <div class="two-col-inputs field-group">
            <div>
              <label class="field-label" for="em-motor">Motor (Litros) *</label>
              <input id="em-motor" type="number" step="0.1" min="0.6" max="8.5" class="input-ctrl" value="${veh.motor_litros}" required />
            </div>
            <div>
              <label class="field-label" for="em-cil">Cilindros *</label>
              <input id="em-cil" type="number" step="1" min="2" max="12" class="input-ctrl" value="${veh.cilindros}" required />
            </div>
          </div>

          <div class="two-col-inputs field-group">
            <div>
              <label class="field-label" for="em-trans">Transmisión *</label>
              <input id="em-trans" type="text" list="em-trans-list" class="input-ctrl" value="${esc(veh.transmision)}" required />
              <datalist id="em-trans-list">
                <option value="Automática"></option>
                <option value="Automática (CVT)"></option>
                <option value="Automática (S8)"></option>
                <option value="Manual / Mecánica (5 vel.)"></option>
                <option value="Manual / Mecánica (6 vel.)"></option>
              </datalist>
            </div>
            <div>
              <label class="field-label" for="em-comb">Combustible *</label>
              <select id="em-comb" class="select-ctrl">
                ${VALID_FUELS.map(
                  (c) => `<option value="${c}" ${c === veh.combustible_nombre ? "selected" : ""}>${esc(c)}</option>`,
                ).join("")}
              </select>
            </div>
          </div>

          <div class="route-box" style="margin-bottom:0.85rem">
            <div class="field-label-row" style="margin-bottom:0.5rem">
              <span class="field-label">Rendimiento (km/galón)</span>
              <button type="button" class="text-link" id="em-auto-comb" title="Calcula el combinado con la fórmula EPA (55% ciudad / 45% carretera)">Recalcular combinado</button>
            </div>
            <div class="cond-grid">
              <div>
                <label class="field-label" for="em-ciudad">Ciudad *</label>
                <input id="em-ciudad" type="number" step="0.1" min="3" max="150" class="input-ctrl" value="${veh.km_gal_ciudad}" required />
              </div>
              <div>
                <label class="field-label" for="em-carretera">Carretera *</label>
                <input id="em-carretera" type="number" step="0.1" min="3" max="150" class="input-ctrl" value="${veh.km_gal_carretera}" required />
              </div>
              <div>
                <label class="field-label" for="em-combinado">Combinado *</label>
                <input id="em-combinado" type="number" step="0.1" min="3" max="150" class="input-ctrl" value="${veh.km_gal_combinado}" required />
              </div>
            </div>
            <p class="field-hint" style="margin-top:0.45rem;margin-bottom:0">
              El simulador Monte Carlo utiliza el rendimiento <strong>en ciudad</strong> como base.
            </p>
          </div>

          <div id="em-preview" class="modal-preview-strip"></div>

          ${
            esBase && editado
              ? `<p class="field-hint" style="margin:0.4rem 0 0">
                  Original: ${esc(orig.marca)} ${esc(orig.modelo)} (${orig.anio}) · ${orig.km_gal_ciudad} / ${orig.km_gal_carretera} / ${orig.km_gal_combinado} km/gal · ${esc(orig.combustible_nombre)}
                 </p>`
              : ""
          }

          <div class="modal-actions">
            <div class="modal-actions-left">
              ${
                esBase && editado
                  ? `<button type="button" class="btn btn-secondary" id="em-restore">Restaurar original</button>`
                  : !esBase
                    ? `<button type="button" class="btn ${confirmDel ? "btn-danger" : "btn-secondary"}" id="em-delete">
                        ${confirmDel ? "Confirmar eliminar" : "Eliminar vehículo"}
                       </button>`
                    : ""
              }
            </div>
            <div class="modal-actions-right">
              <button type="button" class="btn btn-secondary" id="em-cancel">Cancelar</button>
              <button type="submit" class="btn btn-primary">Guardar cambios</button>
            </div>
          </div>
        </form>
      </div>
    </div>`;

  let combManual = false;
  const inpCiudad = document.getElementById("em-ciudad") as HTMLInputElement;
  const inpCarretera = document.getElementById("em-carretera") as HTMLInputElement;
  const inpCombinado = document.getElementById("em-combinado") as HTMLInputElement;
  const selComb = document.getElementById("em-comb") as HTMLSelectElement;

  const updateModalPreview = () => {
    const ciudad = Math.max(3, Number(inpCiudad.value) || veh.km_gal_ciudad);
    const combVal = Math.max(3, Number(inpCombinado.value) || veh.km_gal_combinado);
    const fuel = selComb.value as CombustibleNombre;
    const precio = state.preciosCombustible[fuel];
    const epa = COMBUSTIBLES_SEN_2026[fuel].factorCo2KgPorGalon;
    const mpgCiu = (ciudad / 1.60934).toFixed(1);
    const costoKm = (precio / combVal).toFixed(2);
    const co2Km = ((epa * 1000) / combVal).toFixed(1);
    const prev = document.getElementById("em-preview");
    if (prev) {
      prev.innerHTML = `
        <span><strong>${mpgCiu}</strong> MPG ciudad</span>
        <span><strong>L ${costoKm}</strong> /km est.</span>
        <span><strong>${co2Km}</strong> g CO₂/km</span>`;
    }
  };
  updateModalPreview();

  const onRendChange = () => {
    if (!combManual) {
      const c = Number(inpCiudad.value);
      const h = Number(inpCarretera.value);
      if (Number.isFinite(c) && Number.isFinite(h) && c >= 3 && h >= 3) {
        inpCombinado.value = String(calcCombinadoEpa(c, h));
      }
    }
    updateModalPreview();
  };
  inpCiudad.addEventListener("input", onRendChange);
  inpCarretera.addEventListener("input", onRendChange);
  inpCombinado.addEventListener("input", () => {
    combManual = true;
    updateModalPreview();
  });
  selComb.addEventListener("change", updateModalPreview);

  document.getElementById("em-auto-comb")?.addEventListener("click", () => {
    const c = Number(inpCiudad.value);
    const h = Number(inpCarretera.value);
    if (Number.isFinite(c) && Number.isFinite(h) && c >= 3 && h >= 3) {
      inpCombinado.value = String(calcCombinadoEpa(c, h));
      combManual = true;
      updateModalPreview();
    }
  });

  document.getElementById("em-close")?.addEventListener("click", closeVehicleEditor);
  document.getElementById("em-cancel")?.addEventListener("click", closeVehicleEditor);
  document.getElementById("veh-modal-backdrop")?.addEventListener("click", (ev) => {
    if (ev.target === ev.currentTarget) closeVehicleEditor();
  });

  document.getElementById("em-restore")?.addEventListener("click", () => {
    restoreVehiculoBase(veh.id);
    showToast(`Ficha original de ${orig.marca} ${orig.modelo} restaurada`);
    closeVehicleEditor();
    render();
  });

  document.getElementById("em-delete")?.addEventListener("click", () => {
    if (state.confirmDeleteVehId !== veh.id) {
      state.confirmDeleteVehId = veh.id;
      renderVehicleEditModal();
      return;
    }
    deleteCustomVehicle(veh.id);
    showToast(`Vehículo ${veh.marca} ${veh.modelo} eliminado`);
    closeVehicleEditor();
    render();
  });

  document.getElementById("edit-veh-form")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const marca = (document.getElementById("em-marca") as HTMLInputElement).value.trim();
    const modelo = (document.getElementById("em-modelo") as HTMLInputElement).value.trim();
    const anio = Math.round(Number((document.getElementById("em-anio") as HTMLInputElement).value));
    const categoria = (document.getElementById("em-cat") as HTMLSelectElement).value as CategoriaVehiculo;
    const motor = Number((document.getElementById("em-motor") as HTMLInputElement).value);
    const cilindros = Math.round(Number((document.getElementById("em-cil") as HTMLInputElement).value));
    const transmision = (document.getElementById("em-trans") as HTMLInputElement).value.trim();
    const combustible_nombre = selComb.value as CombustibleNombre;
    const km_gal_ciudad = Number(inpCiudad.value);
    const km_gal_carretera = Number(inpCarretera.value);
    const km_gal_combinado = Number(inpCombinado.value);

    if (!marca || !modelo || !transmision) {
      showToast("Completa marca, modelo y transmisión");
      return;
    }
    if (!Number.isFinite(anio) || anio < 1985 || anio > 2027) {
      showToast("El año debe estar entre 1985 y 2027");
      return;
    }
    if (!Number.isFinite(motor) || motor < 0.6 || motor > 8.5) {
      showToast("El motor debe estar entre 0.6 y 8.5 L");
      return;
    }
    if (!Number.isFinite(cilindros) || cilindros < 2 || cilindros > 12) {
      showToast("Los cilindros deben estar entre 2 y 12");
      return;
    }
    if (
      !Number.isFinite(km_gal_ciudad) ||
      !Number.isFinite(km_gal_carretera) ||
      !Number.isFinite(km_gal_combinado) ||
      km_gal_ciudad < 3 ||
      km_gal_ciudad > 150 ||
      km_gal_carretera < 3 ||
      km_gal_carretera > 150 ||
      km_gal_combinado < 3 ||
      km_gal_combinado > 150
    ) {
      showToast("Los rendimientos deben estar entre 3 y 150 km/gal");
      return;
    }

    const cambios: VehOverride = {
      marca,
      modelo,
      anio,
      categoria,
      motor_litros: motor,
      cilindros,
      transmision,
      combustible_nombre,
      km_gal_ciudad,
      km_gal_carretera,
    };
    const cityOrHwyChanged =
      Math.abs(km_gal_ciudad - veh.km_gal_ciudad) >= 0.01 ||
      Math.abs(km_gal_carretera - veh.km_gal_carretera) >= 0.01;
    if (combManual || !cityOrHwyChanged) {
      cambios.km_gal_combinado = km_gal_combinado;
    }

    setVehOverride(veh.id, cambios);
    showToast(`Cambios guardados en tu navegador (localStorage)`);
    closeVehicleEditor();
    render();
  });

  document.getElementById("em-marca")?.focus();
}

// ============================================================================
// VISTA 2: CATÁLOGO DE VEHÍCULOS (334 MODELOS BASE + PERSONALIZADOS)
// ============================================================================
function renderCatalogo(root: HTMLElement): void {
  const all = getAllVehicles();
  const editedCount = Object.keys(vehOverrides).length;
  const localCount = editedCount + customVehicles.length;
  if (localCount === 0) state.catSoloEditados = false;
  if (editedCount === 0) state.confirmRestoreAll = false;

  const q = state.catSearch.trim().toLowerCase();
  const filtered = all.filter((v) => {
    if (state.catSoloEditados && !v.esPersonalizado && !estaEditado(v.id)) return false;
    if (state.catFuel !== "Todos" && v.combustible_nombre !== state.catFuel) return false;
    if (state.catTipo !== "Todos" && v.categoria !== state.catTipo) return false;
    if (state.catDecada !== "Todas") {
      const dec = Math.floor(v.anio / 10) * 10;
      if (state.catDecada === "2020") {
        if (v.anio < 2020) return false;
      } else if (String(dec) !== state.catDecada) {
        return false;
      }
    }
    if (q) {
      const hay = `${v.marca} ${v.modelo} ${v.anio} ${v.categoria} ${v.combustible_nombre} ${v.transmision}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const shown = filtered.slice(0, state.catLimit);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="res-title">Base de datos de vehículos (2000 – 2026)</h1>
        <p class="res-sub">
          ${filtered.length} de ${all.length} vehículos disponibles · Todos son editables localmente en tu navegador.
        </p>
      </div>
      <div class="view-header-actions">
        ${
          editedCount > 0
            ? `<button type="button" class="btn ${state.confirmRestoreAll ? "btn-danger" : "btn-secondary"}" id="btn-restore-all">
                ${state.confirmRestoreAll ? `Confirmar restaurar (${editedCount})` : `Restaurar base (${editedCount})`}
               </button>`
            : ""
        }
        <button type="button" class="btn btn-primary" id="btn-cat-add">+ Agregar vehículo personalizado</button>
      </div>
    </div>

    <div class="filter-toolbar">
      <div class="search-wrap">
        <input id="cat-search" type="search" class="input-ctrl" placeholder="Buscar marca, modelo, año o transmisión (ej. Corolla 2012, Hilux)..." value="${esc(state.catSearch)}" />
      </div>
      <div class="filter-pills">
        ${(["Todos", "Gasolina Regular", "Gasolina Superior", "Diésel"] as const)
          .map(
            (f) =>
              `<button type="button" class="pill-btn ${state.catFuel === f ? "is-active" : ""}" data-cfuel="${f}">${f}</button>`,
          )
          .join("")}
      </div>
    </div>

    <div class="filter-toolbar" style="margin-top:-0.5rem">
      <div class="filter-pills">
        ${(["Todos", "Turismo", "SUV", "Pick-up", "Compacto", "Híbrido"] as const)
          .map(
            (t) =>
              `<button type="button" class="pill-btn ${state.catTipo === t ? "is-active" : ""}" data-ctipo="${t}">${t}</button>`,
          )
          .join("")}
      </div>
      <div class="filter-pills">
        ${([
          ["Todas", "Todos los años"],
          ["2000", "2000–2009"],
          ["2010", "2010–2019"],
          ["2020", "2020–2026+"],
        ] as const)
          .map(
            ([val, lbl]) =>
              `<button type="button" class="pill-btn ${state.catDecada === val ? "is-active" : ""}" data-cdec="${val}">${lbl}</button>`,
          )
          .join("")}
        ${
          localCount > 0
            ? `<button type="button" class="pill-btn ${state.catSoloEditados ? "is-active" : ""}" id="btn-filter-edited">
                Editados / míos (${localCount})
               </button>`
            : ""
        }
      </div>
    </div>

    ${
      shown.length === 0
        ? `
          <div class="panel" style="text-align:center;padding:2.5rem 1.5rem">
            <h3 class="panel-title">No encontramos ese vehículo en el catálogo</h3>
            <p class="panel-sub">Puedes registrarlo manualmente en 20 segundos para usarlo en la simulación.</p>
            <button type="button" class="btn btn-primary" id="btn-empty-add">+ Agregar mi vehículo</button>
          </div>
        `
        : `
          <div class="catalog-grid">
            ${shown
              .map((v) => {
                const isSel = v.id === state.vehiculoId;
                const isEdited = !v.esPersonalizado && estaEditado(v.id);
                const precio = state.preciosCombustible[v.combustible_nombre];
                const costoKm = (precio / Math.max(1, v.km_gal_combinado)).toFixed(2);
                const confirmDel = !!v.esPersonalizado && state.confirmDeleteVehId === v.id;
                return `
                  <article class="veh-card ${isSel ? "is-selected" : ""}">
                    <div class="veh-card-top">
                      <div>
                        <h3>${esc(v.marca)} ${esc(v.modelo)} (${v.anio})</h3>
                        <div class="veh-card-meta">
                          ${esc(v.categoria)} · ${v.motor_litros}L · ${v.cilindros} cil. · ${esc(v.transmision)}
                        </div>
                        ${
                          v.esPersonalizado || isEdited
                            ? `<div class="veh-local-tags">
                                ${v.esPersonalizado ? `<span class="badge badge-lime">Personalizado</span>` : ""}
                                ${isEdited ? `<span class="badge badge-amber">Editado local</span>` : ""}
                               </div>`
                            : ""
                        }
                      </div>
                      <span class="badge ${fuelBadgeClass(v.combustible_nombre)}">${esc(v.combustible_nombre.replace("Gasolina ", ""))}</span>
                    </div>
                    <div class="veh-metrics">
                      <div><span>Ciudad</span><strong>${v.km_gal_ciudad} km/gal</strong></div>
                      <div><span>Combinado</span><strong>${v.km_gal_combinado} km/gal</strong></div>
                      <div><span>Costo est.</span><strong>L ${costoKm}/km</strong></div>
                    </div>
                    <div class="veh-card-actions">
                      <button type="button" class="btn ${isSel ? "btn-primary" : "btn-secondary"}" data-pick-veh="${v.id}">
                        ${isSel ? "Activo en simulador" : "Usar en simulador"}
                      </button>
                      <button type="button" class="btn btn-secondary" data-edit-veh="${v.id}">Editar</button>
                      ${
                        isEdited
                          ? `<button type="button" class="btn btn-ghost-muted" data-restore-card="${v.id}" title="Volver a valores originales">Restaurar</button>`
                          : v.esPersonalizado
                            ? `<button type="button" class="btn ${confirmDel ? "btn-danger" : "btn-ghost-muted"}" data-del-card="${v.id}">
                                ${confirmDel ? "Confirmar" : "Eliminar"}
                               </button>`
                            : ""
                      }
                    </div>
                  </article>
                `;
              })
              .join("")}
          </div>
          ${
            filtered.length > shown.length
              ? `<div style="text-align:center;margin-top:1.25rem">
                  <button type="button" class="btn btn-secondary" id="btn-load-more">
                    Mostrar más vehículos (${shown.length} de ${filtered.length})
                  </button>
                </div>`
              : ""
          }
        `
    }
  `;

  const searchInp = document.getElementById("cat-search") as HTMLInputElement;
  searchInp?.addEventListener("input", () => {
    const selStart = searchInp.selectionStart ?? searchInp.value.length;
    const selEnd = searchInp.selectionEnd ?? searchInp.value.length;
    state.catSearch = searchInp.value;
    state.catLimit = 24;
    render();
    const nextInp = document.getElementById("cat-search") as HTMLInputElement | null;
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(selStart, selEnd);
    }
  });

  document.getElementById("btn-cat-add")?.addEventListener("click", () => navigate("agregar"));
  document.getElementById("btn-empty-add")?.addEventListener("click", () => navigate("agregar"));

  document.getElementById("btn-restore-all")?.addEventListener("click", () => {
    if (!state.confirmRestoreAll) {
      state.confirmRestoreAll = true;
      render();
      return;
    }
    state.confirmRestoreAll = false;
    restoreAllVehiculosBase();
    showToast("Se restauraron todos los vehículos base a sus valores originales");
    render();
  });

  document.getElementById("btn-filter-edited")?.addEventListener("click", () => {
    state.catSoloEditados = !state.catSoloEditados;
    state.catLimit = 24;
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-cfuel]").forEach((b) => {
    b.addEventListener("click", () => {
      state.catFuel = b.dataset.cfuel as typeof state.catFuel;
      state.catLimit = 24;
      render();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-ctipo]").forEach((b) => {
    b.addEventListener("click", () => {
      state.catTipo = b.dataset.ctipo as typeof state.catTipo;
      state.catLimit = 24;
      render();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-cdec]").forEach((b) => {
    b.addEventListener("click", () => {
      state.catDecada = b.dataset.cdec as typeof state.catDecada;
      state.catLimit = 24;
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-pick-veh]").forEach((b) => {
    b.addEventListener("click", () => {
      state.vehiculoId = Number(b.dataset.pickVeh);
      persistState();
      const picked = getSelectedVehicle();
      showToast(`Vehículo activo: ${picked.marca} ${picked.modelo} ${picked.anio}`);
      navigate("simulador");
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-edit-veh]").forEach((b) => {
    b.addEventListener("click", () => openVehicleEditor(Number(b.dataset.editVeh)));
  });

  root.querySelectorAll<HTMLButtonElement>("[data-restore-card]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = Number(b.dataset.restoreCard);
      restoreVehiculoBase(id);
      showToast("Vehículo restaurado a su ficha original");
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-del-card]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = Number(b.dataset.delCard);
      if (state.confirmDeleteVehId !== id) {
        state.confirmDeleteVehId = id;
        render();
        return;
      }
      state.confirmDeleteVehId = null;
      deleteCustomVehicle(id);
      showToast("Vehículo personalizado eliminado");
      render();
    });
  });

  document.getElementById("btn-load-more")?.addEventListener("click", () => {
    state.catLimit += 24;
    render();
  });
}

// ============================================================================
// VISTA 3: AGREGAR VEHÍCULO PERSONALIZADO (SI NO ESTÁ EN LA BASE)
// ============================================================================
function renderAgregarVehiculo(root: HTMLElement): void {
  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="res-title">Agregar vehículo personalizado</h1>
        <p class="res-sub">
          Si tu automóvil no aparece en la base de ${baseVehicles.length} modelos, ingrésalo aquí. Se guardará solo en tu navegador (localStorage).
        </p>
      </div>
      <button type="button" class="btn btn-secondary" id="btn-back-cat">Volver al catálogo</button>
    </div>

    <div class="add-veh-grid">
      <form id="add-veh-form" class="panel">
        <h2 class="panel-title">Especificaciones del automóvil</h2>
        <p class="panel-sub">Los campos de rendimiento se convierten automáticamente a km/galón.</p>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-marca">Marca *</label>
            <input id="av-marca" type="text" class="input-ctrl" placeholder="Ej. Toyota, Suzuki, Hyundai" required />
          </div>
          <div>
            <label class="field-label" for="av-modelo">Modelo *</label>
            <input id="av-modelo" type="text" class="input-ctrl" placeholder="Ej. Yaris Hatchback, Alto" required />
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-anio">Año (1985 – 2027) *</label>
            <input id="av-anio" type="number" min="1985" max="2027" class="input-ctrl" value="2018" required />
          </div>
          <div>
            <label class="field-label" for="av-cat">Categoría *</label>
            <select id="av-cat" class="select-ctrl">
              ${VALID_CATEGORIES.map((c) => `<option value="${c}" ${c === "Turismo" ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-motor">Motor (Litros) *</label>
            <input id="av-motor" type="number" step="0.1" min="0.6" max="8.5" class="input-ctrl" value="1.6" required />
          </div>
          <div>
            <label class="field-label" for="av-cil">Cilindros *</label>
            <input id="av-cil" type="number" step="1" min="2" max="12" class="input-ctrl" value="4" required />
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-trans">Transmisión *</label>
            <input id="av-trans" type="text" list="av-trans-list" class="input-ctrl" value="Automática" required />
            <datalist id="av-trans-list">
              <option value="Automática"></option>
              <option value="Automática (CVT)"></option>
              <option value="Manual / Mecánica (5 vel.)"></option>
              <option value="Manual / Mecánica (6 vel.)"></option>
            </datalist>
          </div>
          <div>
            <label class="field-label" for="av-fuel">Tipo de combustible *</label>
            <select id="av-fuel" class="select-ctrl">
              <option value="Gasolina Regular">Gasolina Regular (L ${state.preciosCombustible["Gasolina Regular"].toFixed(2)}/gal)</option>
              <option value="Gasolina Superior">Gasolina Superior (L ${state.preciosCombustible["Gasolina Superior"].toFixed(2)}/gal)</option>
              <option value="Diésel">Diésel (L ${state.preciosCombustible["Diésel"].toFixed(2)}/gal)</option>
            </select>
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-unit">Unidad de rendimiento</label>
            <select id="av-unit" class="select-ctrl">
              <option value="kmgal">Kilómetros por galón (km/gal)</option>
              <option value="mpg">Millas por galón (MPG)</option>
              <option value="l100">Litros por 100 km (L/100km)</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="av-rend">Rendimiento promedio *</label>
            <input id="av-rend" type="number" step="0.1" min="1" max="200" class="input-ctrl" value="44" required />
          </div>
        </div>
        <p class="field-hint" style="margin-top:-0.4rem;margin-bottom:1rem">
          La simulación usa el rendimiento <strong>en ciudad</strong> (estimado al 88% del promedio).
          Luego puedes editar ciudad, carretera o cualquier dato desde «Vehículos» o «Simular».
        </p>

        <button type="submit" class="btn btn-primary btn-full">Guardar vehículo y usar en simulador</button>
      </form>

      <!-- Vista previa en vivo del vehículo a agregar -->
      <aside class="panel">
        <h2 class="panel-title">Vista previa del cálculo</h2>
        <p class="panel-sub">Así se integrará tu vehículo al motor Monte Carlo y a tus datos locales (localStorage).</p>

        <div id="av-preview" class="selected-veh-card" style="margin-top:0.5rem"></div>

        ${
          customVehicles.length > 0
            ? `
              <div style="margin-top:1.1rem">
                <h3 class="panel-title" style="font-size:0.95rem">Tus vehículos personalizados (${customVehicles.length})</h3>
                <div style="display:flex;flex-direction:column;gap:0.5rem;margin-top:0.5rem">
                  ${customVehicles
                    .map((cv) => {
                      const confirmDel = state.confirmDeleteVehId === cv.id;
                      return `
                      <div class="custom-veh-item">
                        <div class="custom-veh-info">
                          <strong>${esc(cv.marca)} ${esc(cv.modelo)}</strong> (${cv.anio})
                          <span>${cv.km_gal_ciudad} ciudad · ${cv.km_gal_combinado} comb. km/gal</span>
                        </div>
                        <div class="custom-veh-btns">
                          <button type="button" class="text-link" data-use-custom="${cv.id}">Usar</button>
                          <button type="button" class="text-link" data-edit-custom="${cv.id}">Editar</button>
                          <button type="button" class="text-link ${confirmDel ? "is-danger-link" : ""}" data-del-custom="${cv.id}">
                            ${confirmDel ? "Confirmar" : "Eliminar"}
                          </button>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>
              </div>
            `
            : ""
        }
      </aside>
    </div>
  `;

  document.getElementById("btn-back-cat")?.addEventListener("click", () => navigate("catalogo"));

  const computeKmGal = () => {
    const marca = (document.getElementById("av-marca") as HTMLInputElement).value.trim() || "Mi Vehículo";
    const modelo = (document.getElementById("av-modelo") as HTMLInputElement).value.trim() || "Personalizado";
    const anio = Math.round(Number((document.getElementById("av-anio") as HTMLInputElement).value) || 2018);
    const motor = Number((document.getElementById("av-motor") as HTMLInputElement).value) || 1.6;
    const cilindros = Math.round(Number((document.getElementById("av-cil") as HTMLInputElement).value) || 4);
    const transmision = (document.getElementById("av-trans") as HTMLInputElement).value.trim() || "Automática";
    const cat = (document.getElementById("av-cat") as HTMLSelectElement).value as CategoriaVehiculo;
    const fuel = (document.getElementById("av-fuel") as HTMLSelectElement).value as CombustibleNombre;
    const unit = (document.getElementById("av-unit") as HTMLSelectElement).value;
    const rawVal = Number((document.getElementById("av-rend") as HTMLInputElement).value);

    let kmGal = Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 40;
    if (unit === "mpg") kmGal = kmGal * 1.60934;
    else if (unit === "l100") kmGal = 378.541 / kmGal;
    return {
      kmGal: Number(kmGal.toFixed(1)),
      kmCiudad: Number((kmGal * 0.88).toFixed(1)),
      kmCarretera: Number((kmGal * 1.15).toFixed(1)),
      fuel,
      marca,
      modelo,
      anio,
      motor,
      cilindros,
      transmision,
      cat,
    };
  };

  const updatePreview = () => {
    const p = computeKmGal();
    const precio = state.preciosCombustible[p.fuel];
    const costoKm = (precio / Math.max(1, p.kmGal)).toFixed(2);
    const box = document.getElementById("av-preview")!;
    box.className = `selected-veh-card ${
      p.fuel === "Gasolina Superior" ? "is-superior" : p.fuel === "Diésel" ? "is-diesel" : ""
    }`;
    box.innerHTML = `
      <div class="sv-name">${esc(p.marca)} ${esc(p.modelo)} (${p.anio})</div>
      <div class="sv-specs">${esc(p.cat)} · ${p.motor}L · ${p.cilindros} cil. · ${esc(p.transmision)} · ${esc(p.fuel)}</div>
      <div class="veh-metrics" style="margin-top:0.65rem">
        <div><span>Ciudad (sim.)</span><strong>${p.kmCiudad} km/gal</strong></div>
        <div><span>Combinado</span><strong>${p.kmGal} km/gal</strong></div>
        <div><span>Costo base</span><strong>L ${costoKm}/km</strong></div>
      </div>
    `;
  };

  updatePreview();
  document.getElementById("add-veh-form")!.addEventListener("input", updatePreview);
  document.getElementById("add-veh-form")!.addEventListener("change", updatePreview);

  document.getElementById("add-veh-form")!.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const p = computeKmGal();
    if (p.kmGal < 3 || p.kmGal > 150) {
      showToast("El rendimiento equivalente debe quedar entre 3 y 150 km/gal");
      return;
    }
    const maxId = getAllVehicles().reduce((m, v) => Math.max(m, v.id), 0);
    const combRef = COMBUSTIBLES_SEN_2026[p.fuel];
    const newVeh = recomputeDerivedMetrics({
      id: Math.max(Date.now(), maxId + 1),
      marca: p.marca,
      modelo: p.modelo,
      anio: p.anio,
      categoria: p.cat,
      motor_litros: p.motor,
      cilindros: p.cilindros,
      transmision: p.transmision,
      combustible_id: combRef.id,
      combustible_nombre: p.fuel,
      km_gal_ciudad: p.kmCiudad,
      km_gal_carretera: p.kmCarretera,
      km_gal_combinado: p.kmGal,
      mpg_ciudad: 0,
      mpg_carretera: 0,
      mpg_combinado: 0,
      co2_g_por_km: 0,
      fuente: "Ingresado por usuario",
      epa_vehicle_id: null,
      esPersonalizado: true,
    });
    customVehicles = [newVeh, ...customVehicles];
    saveCustomVehicles(customVehicles);
    state.vehiculoId = newVeh.id;
    persistState();
    showToast(`Vehículo ${newVeh.marca} ${newVeh.modelo} guardado localmente y seleccionado`);
    navigate("simulador");
  });

  root.querySelectorAll<HTMLButtonElement>("[data-use-custom]").forEach((b) => {
    b.addEventListener("click", () => {
      state.vehiculoId = Number(b.dataset.useCustom);
      persistState();
      navigate("simulador");
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-edit-custom]").forEach((b) => {
    b.addEventListener("click", () => openVehicleEditor(Number(b.dataset.editCustom)));
  });

  root.querySelectorAll<HTMLButtonElement>("[data-del-custom]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = Number(b.dataset.delCustom);
      if (state.confirmDeleteVehId !== id) {
        state.confirmDeleteVehId = id;
        render();
        return;
      }
      state.confirmDeleteVehId = null;
      deleteCustomVehicle(id);
      showToast("Vehículo personalizado eliminado");
      render();
    });
  });
}

// ============================================================================
// VISTA 3: COMPARAR ESCENARIOS (vehiculo + condiciones; iguales para todos o distintas)
// ============================================================================
type FilaComparacion = {
  esc: EscenarioComp;
  /** Si el carro tenia datos editados solo en este escenario al momento de comparar */
  editado: boolean;
  veh: Vehiculo;
  cond: CondicionesComp;
  input: SimulationInput;
  result: SimulationResult;
};

let ultimaComparacion: {
  firma: string;
  mismas: boolean;
  filas: FilaComparacion[];
  hora: string;
} | null = null;

let siguienteEscenarioId =
  state.compEscenarios.reduce((m, e) => Math.max(m, e.id), 0) + 1;

/** Busca un vehiculo por su etiqueta exacta o, si no, por palabras (solo si hay una unica coincidencia). */
function buscarVehiculo(texto: string, candidatos: Vehiculo[] = getAllVehicles()): Vehiculo | undefined {
  const q = texto.trim().toLowerCase();
  if (!q) return undefined;
  const exacto = candidatos.find((v) => etiquetaVehiculo(v).toLowerCase() === q);
  if (exacto) return exacto;
  const palabras = q.replace(/[()]/g, "").split(/\s+/);
  const coincidencias = candidatos.filter((v) => {
    const t = etiquetaVehiculo(v).toLowerCase();
    return palabras.every((p) => t.includes(p));
  });
  return coincidencias.length === 1 ? coincidencias[0] : undefined;
}

function nuevoEscenario(vehiculoId: number, cond: CondicionesComp, vehEdit?: VehOverride): EscenarioComp {
  return { id: siguienteEscenarioId++, vehiculoId, cond: { ...cond }, vehEdit: vehEdit ? { ...vehEdit } : undefined };
}

function escenarioEditado(e: EscenarioComp): boolean {
  return !!e.vehEdit && (e.vehEdit.km_gal_ciudad !== undefined || e.vehEdit.combustible_nombre !== undefined);
}

/** Aplica los datos editados solo para el escenario sobre el carro (que ya trae las ediciones generales). */
function vehiculoDeEscenario(base: Vehiculo, e: EscenarioComp): Vehiculo {
  if (!escenarioEditado(e)) return base;
  const v = { ...base };
  if (e.vehEdit!.km_gal_ciudad !== undefined) v.km_gal_ciudad = e.vehEdit!.km_gal_ciudad;
  const comb = e.vehEdit!.combustible_nombre;
  if (comb && COMBUSTIBLES_SEN_2026[comb]) {
    v.combustible_nombre = comb;
    v.combustible_id = COMBUSTIBLES_SEN_2026[comb].id;
  }
  return v;
}

function condDeEscenario(e: EscenarioComp): CondicionesComp {
  return state.compMismas && state.compComun ? state.compComun : e.cond;
}

/** Misma construccion que buildSimInput(), pero con el vehiculo y las condiciones del escenario. */
function inputParaEscenario(veh: Vehiculo, c: CondicionesComp): SimulationInput {
  const route = getRouteInfo(c);
  return {
    vehiculo: veh,
    precioCombustibleL: state.preciosCombustible[veh.combustible_nombre],
    distanciaKmIda: route.distanciaKm,
    idaYVuelta: c.idaYVuelta,
    cuotaPasajeroL: c.cuotaPasajeroL,
    horizonteDias: c.horizonteDias,
    franjaId: c.franjaId,
    uberMediaL: getUberMediaPara(c, route.uberMediaL),
    iteraciones: state.iteraciones,
    prob0: state.prob0Pct / 100,
    prob1: state.prob1Pct / 100,
    factorViajeEvitado: state.factorEvitadoPct / 100,
  };
}

function escenariosValidos(): Array<{ esc: EscenarioComp; veh: Vehiculo; base: Vehiculo; cond: CondicionesComp }> {
  const all = getAllVehicles();
  const out: Array<{ esc: EscenarioComp; veh: Vehiculo; base: Vehiculo; cond: CondicionesComp }> = [];
  for (const esc of state.compEscenarios) {
    const base = all.find((v) => v.id === esc.vehiculoId);
    if (base) out.push({ esc, veh: vehiculoDeEscenario(base, esc), base, cond: condDeEscenario(esc) });
  }
  return out;
}

/** Datos del carro del escenario, con boton Editar / Restaurar (cambios solo para este escenario). */
function renderDatosVehiculoEscenario(e: EscenarioComp, veh: Vehiculo, base: Vehiculo): string {
  const abierto = state.compEditAbierto === e.id;
  const editado = escenarioEditado(e);
  const km = veh.km_gal_ciudad > 0 ? veh.km_gal_ciudad : veh.km_gal_combinado;
  return `
    <div class="comp-veh-data" data-cv-target="${e.id}">
      <div class="comp-veh-line">
        <span class="comp-veh-spec">
          ${km} km/gal en ciudad · ${esc(veh.combustible_nombre)}
          ${editado ? `<span class="badge badge-amber">Editado aquí</span>` : ""}
        </span>
        <span class="comp-veh-actions">
          <button type="button" class="text-link" data-cv-toggle>${abierto ? "Cerrar" : "Editar"}</button>
          ${editado ? `<button type="button" class="text-link" data-cv-reset>Restaurar</button>` : ""}
        </span>
      </div>
      ${
        abierto
          ? `<div class="two-col-inputs comp-veh-edit">
              <div>
                <label class="field-label" for="cv-km-${e.id}">Rendimiento en ciudad (km/gal)</label>
                <input id="cv-km-${e.id}" data-cv="km" type="number" step="0.1" min="3" max="150" class="input-ctrl" value="${km}" />
              </div>
              <div>
                <label class="field-label" for="cv-comb-${e.id}">Combustible</label>
                <select id="cv-comb-${e.id}" data-cv="comb" class="select-ctrl">
                  ${(Object.keys(COMBUSTIBLES_SEN_2026) as CombustibleNombre[])
                    .map((c) => `<option value="${c}" ${c === veh.combustible_nombre ? "selected" : ""}>${esc(c)}</option>`)
                    .join("")}
                </select>
              </div>
            </div>
            <p class="field-hint comp-veh-hint">
              Solo cambia en este escenario; el carro no se modifica en Simular ni en Vehículos.
              Dato del carro: ${base.km_gal_ciudad} km/gal · ${esc(base.combustible_nombre)}.
            </p>`
          : ""
      }
    </div>`;
}

function firmaComparacion(): string {
  return JSON.stringify({
    mismas: state.compMismas,
    escenarios: escenariosValidos().map((x) => firmaSimInput(inputParaEscenario(x.veh, x.cond))),
  });
}

function asegurarEscenariosComparacion(): void {
  const all = getAllVehicles();
  if (!state.compComun) state.compComun = condicionesDesdeSimulador();
  state.compEscenarios = state.compEscenarios
    .filter((e) => all.some((v) => v.id === e.vehiculoId))
    .slice(0, MAX_COMPARAR);
  if (state.compEscenarios.length === 0) {
    state.compEscenarios = [nuevoEscenario(state.vehiculoId, state.compComun)];
  }
}

/** Desde el simulador: la comparacion arranca con el carro y las condiciones del simulador. */
function prepararComparacionDesdeSimulador(vehId: number): void {
  const cond = condicionesDesdeSimulador();
  state.compComun = { ...cond };
  const primero = nuevoEscenario(vehId, cond);
  const resto = state.compEscenarios.filter((e) => !(state.compMismas && e.vehiculoId === vehId));
  state.compEscenarios = [primero, ...resto].slice(0, MAX_COMPARAR);
}

function ejecutarComparacion(): void {
  ultimaComparacion = {
    firma: firmaComparacion(),
    mismas: state.compMismas,
    filas: escenariosValidos().map((x) => {
      const input = inputParaEscenario(x.veh, x.cond);
      return {
        esc: x.esc,
        editado: escenarioEditado(x.esc),
        veh: x.veh,
        cond: { ...x.cond },
        input,
        result: runMonteCarlo(input),
      };
    }),
    hora: new Date().toLocaleTimeString("es-HN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

function resumenCondiciones(c: CondicionesComp): string {
  const route = getRouteInfo(c);
  const franja = FRANJAS_HORARIAS.find((f) => f.id === c.franjaId) ?? FRANJAS_HORARIAS[0];
  return `${route.etiqueta} · ${route.distanciaKm} km ${c.idaYVuelta ? "ida y vuelta" : "solo ida"} · L ${c.cuotaPasajeroL}/viaje · ${c.horizonteDias} días · ${franja.corto}`;
}

/** Editor compacto de condiciones. target = "comun" o el id del escenario. */
function renderEditorCondiciones(c: CondicionesComp, target: string): string {
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === c.deptoId) ?? DEPARTAMENTOS_RUTAS[0];
  const route = getRouteInfo(c);
  const manual = c.routeMode === "manual" || !depto.disponible;
  const uid = `cp-${target}`;
  const opcionesLugar = (sel: string) =>
    depto.lugares
      .map((l) => `<option value="${l.id}" ${l.id === sel ? "selected" : ""}>${esc(l.nombre)}</option>`)
      .join("");

  return `
    <div class="cond-editor" data-cp-target="${target}">
      <div class="field-group">
        <label class="field-label" for="${uid}-depto">Departamento</label>
        <select id="${uid}-depto" data-cp="deptoId" class="select-ctrl">
          ${DEPARTAMENTOS_RUTAS.map(
            (d) =>
              `<option value="${d.id}" ${d.id === c.deptoId ? "selected" : ""} ${!d.disponible ? "disabled" : ""}>
                ${esc(d.nombre)} (${esc(d.ciudadPrincipal)})
              </option>`,
          ).join("")}
        </select>
      </div>
      <div class="field-label-row">
        <span class="field-label">Trayecto</span>
        <div class="route-mode-tabs">
          <button type="button" class="mini-seg ${!manual ? "is-active" : ""}" data-cp-rmode="lugares">Por lugares</button>
          <button type="button" class="mini-seg ${manual ? "is-active" : ""}" data-cp-rmode="manual">Km manual</button>
        </div>
      </div>
      ${
        manual
          ? `<div class="field-group">
              <label class="field-label" for="${uid}-km">Distancia solo ida (km)</label>
              <input id="${uid}-km" data-cp="distanciaManualKm" type="number" step="0.5" min="1" max="80" class="input-ctrl" value="${c.distanciaManualKm}" />
            </div>`
          : `<div class="two-col-inputs field-group">
              <div>
                <label class="field-label" for="${uid}-o">Origen</label>
                <select id="${uid}-o" data-cp="origenId" class="select-ctrl">${opcionesLugar(c.origenId)}</select>
              </div>
              <div>
                <label class="field-label" for="${uid}-d">Destino</label>
                <select id="${uid}-d" data-cp="destinoId" class="select-ctrl">${opcionesLugar(c.destinoId)}</select>
              </div>
            </div>`
      }
      <p class="field-hint cond-hint">
        ${route.distanciaKm} km solo ida · Ref. Taxi L ${getUberMediaPara(c, route.uberMediaL)}
      </p>
      <div class="cond-grid">
        <div>
          <label class="field-label" for="${uid}-cuota">Cuota (L/viaje)</label>
          <input id="${uid}-cuota" data-cp="cuotaPasajeroL" type="number" step="1" min="10" max="300" class="input-ctrl" value="${c.cuotaPasajeroL}" />
        </div>
        <div>
          <label class="field-label" for="${uid}-dias">Días</label>
          <input id="${uid}-dias" data-cp="horizonteDias" type="number" step="1" min="5" max="60" class="input-ctrl" value="${c.horizonteDias}" />
        </div>
        <div>
          <label class="field-label" for="${uid}-franja">Horario</label>
          <select id="${uid}-franja" data-cp="franjaId" class="select-ctrl">
            ${FRANJAS_HORARIAS.map(
              (f) => `<option value="${f.id}" ${f.id === c.franjaId ? "selected" : ""}>${esc(f.corto)}</option>`,
            ).join("")}
          </select>
        </div>
      </div>
      <label class="field-label cond-check">
        <input type="checkbox" data-cp="idaYVuelta" ${c.idaYVuelta ? "checked" : ""} />
        <span>Ida y vuelta cada jornada</span>
      </label>
    </div>`;
}

function renderResultadosComparacion(comp: NonNullable<typeof ultimaComparacion>): string {
  const esConductor = state.rol === "conductor";
  const mismas = comp.mismas;
  const fmtL = (n: number) => `L ${n.toLocaleString("es-HN")}`;

  // Nombre de cada columna: el carro (con su dato editado, si aplica) o "Escenario n".
  // Si el mismo nombre se repite, se numera para distinguirlos.
  const kmDe = (v: Vehiculo) => (v.km_gal_ciudad > 0 ? v.km_gal_ciudad : v.km_gal_combinado);
  const nombresCarro = comp.filas.map(
    (f) => `${etiquetaVehiculo(f.veh)}${f.editado ? ` · ${kmDe(f.veh)} km/gal` : ""}`,
  );
  const nombreColumna = (i: number) => {
    if (!mismas) return `Escenario ${i + 1}`;
    const repetido = nombresCarro.filter((n) => n === nombresCarro[i]).length > 1;
    return repetido ? `${nombresCarro[i]} (${i + 1})` : nombresCarro[i];
  };

  const filas = comp.filas.map((f, i) => {
    const r = f.result;
    const ratio = r.gastoSoloConductorL > 0 ? r.ingresoCuotasL / r.gastoSoloConductorL : 0;
    return {
      ...f,
      ratio,
      cuota100: ratio > 0 ? Math.ceil(f.input.cuotaPasajeroL / ratio) : null,
      nombre: nombreColumna(i),
      kmGal: kmDe(f.veh),
      route: getRouteInfo(f.cond),
      franja: FRANJAS_HORARIAS.find((x) => x.id === f.cond.franjaId) ?? FRANJAS_HORARIAS[0],
    };
  });
  type FilaComp = (typeof filas)[number];

  const porRecuperacion = [...filas].sort((a, b) => b.ratio - a.ratio);
  const mejor = porRecuperacion[0];
  const peor = porRecuperacion[porRecuperacion.length - 1];
  const masCo2 = [...filas].sort((a, b) => b.result.co2EvitadoKg - a.result.co2EvitadoKg)[0];
  const mejorPasajero = [...filas].sort((a, b) => b.result.ahorroPasajeroL - a.result.ahorroPasajeroL)[0];
  const recTxt = (f: FilaComp) => (f.ratio >= 1 ? "el 100% (cubre todo)" : `el ${f.result.recuperacionPct}%`);
  const detalle = (f: FilaComp) => `${esc(etiquetaVehiculo(f.veh))}, L ${f.input.cuotaPasajeroL}/viaje`;
  const empateRecuperacion = (mejor.ratio - peor.ratio) * 100 < 1;
  const ahorros = filas.map((f) => f.result.ahorroPasajeroL);
  const ahorroMin = Math.min(...ahorros);
  const ahorroMax = Math.max(...ahorros);
  const cuotasTxt = filas
    .map(
      (f) =>
        `${mismas ? `${esc(f.veh.marca)} ${esc(f.veh.modelo)}` : esc(f.nombre)}: <strong>${f.cuota100 === null ? "—" : `L ${f.cuota100}`}</strong>`,
    )
    .join(" · ");

  let recomendacion: string;
  if (esConductor) {
    const principal = empateRecuperacion
      ? `${mismas ? "Con estos vehículos" : "En estos escenarios"} recuperas prácticamente lo mismo: cerca del <strong>${mejor.result.recuperacionPct}%</strong> de tu gasto.`
      : mismas
        ? `Con el <strong>${esc(mejor.nombre)}</strong> recuperas más: ${recTxt(mejor)} de tu gasto, frente a ${recTxt(peor)} con el ${esc(peor.nombre)}.`
        : `El <strong>${esc(mejor.nombre)}</strong> (${detalle(mejor)}) es el que más recupera: ${recTxt(mejor)} de tu gasto.
           El que menos es el ${esc(peor.nombre)}, con ${recTxt(peor)}.`;
    const co2 =
      masCo2 !== mejor
        ? mismas
          ? `El <strong>${esc(masCo2.nombre)}</strong> evita más CO₂ al compartir (${masCo2.result.co2EvitadoKg} kg), porque cada viaje individual que reemplaza consume más combustible.`
          : `El <strong>${esc(masCo2.nombre)}</strong> es el que más CO₂ evita (${masCo2.result.co2EvitadoKg} kg).`
        : "";
    recomendacion = `
      <p class="answer-main">${principal}</p>
      <p class="answer-sub">Cuota para cubrir todo tu gasto en combustible - ${cuotasTxt}</p>
      ${co2 ? `<p class="answer-tip">${co2}</p>` : ""}`;
  } else if (mismas) {
    recomendacion = `
      <p class="answer-main">
        Para el pasajero, el ahorro es prácticamente el mismo con cualquiera de estos vehículos:
        <strong>${ahorroMin === ahorroMax ? fmtL(ahorroMin) : `${fmtL(ahorroMin)} – ${fmtL(ahorroMax)}`}</strong>
        en ${filas[0].input.horizonteDias} días.
      </p>
      <p class="answer-sub">Depende de la cuota y de la tarifa de Taxi/Uber, no del carro.</p>
      <p class="answer-tip">
        Lo que sí cambia es el CO₂ evitado: con el <strong>${esc(masCo2.nombre)}</strong> se evitan ${masCo2.result.co2EvitadoKg} kg.
        Para el conductor, el ${esc(mejor.nombre)} es el que más recupera (${recTxt(mejor)}).
      </p>`;
  } else {
    recomendacion = `
      <p class="answer-main">
        Para el pasajero, el <strong>${esc(mejorPasajero.nombre)}</strong> (${detalle(mejorPasajero)}) es el que más ahorra:
        <strong>${fmtL(mejorPasajero.result.ahorroPasajeroL)}</strong> en ${mejorPasajero.input.horizonteDias} días.
      </p>
      <p class="answer-sub">El ahorro del pasajero depende sobre todo de la cuota y de la tarifa de Taxi/Uber de la ruta, no del carro.</p>
      <p class="answer-tip">Para el conductor, el ${esc(mejor.nombre)} es el que más recupera (${recTxt(mejor)}).</p>`;
  }

  const filasTabla: Array<{
    label: string;
    tip?: string;
    val: (f: FilaComp) => string;
    num?: (f: FilaComp) => number;
    mejor?: "max" | "min";
  }> = [
    ...(mismas
      ? []
      : [
          {
            label: "Vehículo",
            val: (f: FilaComp) =>
              `${esc(etiquetaVehiculo(f.veh))}${f.editado ? `<span class="comp-muted">Datos editados en este escenario</span>` : ""}`,
          },
          {
            label: "Trayecto",
            val: (f: FilaComp) =>
              `${esc(f.route.etiqueta)}<span class="comp-muted">${f.route.distanciaKm} km ${f.cond.idaYVuelta ? "ida y vuelta" : "solo ida"}</span>`,
          },
          { label: "Cuota por viaje", val: (f: FilaComp) => `L ${f.input.cuotaPasajeroL}` },
          { label: "Días · horario", val: (f: FilaComp) => `${f.input.horizonteDias} días · ${esc(f.franja.corto)}` },
        ]),
    {
      label: "Combustible",
      val: (f) =>
        `<span class="badge ${fuelBadgeClass(f.veh.combustible_nombre)}">${esc(f.veh.combustible_nombre.replace("Gasolina ", ""))}</span>
         <span class="comp-muted">L ${f.input.precioCombustibleL.toFixed(2)}/gal</span>`,
    },
    {
      label: "Rendimiento en ciudad",
      val: (f) => `${f.kmGal} km/gal${f.editado ? `<span class="comp-muted">editado</span>` : ""}`,
      num: (f) => f.kmGal,
      mejor: "max",
    },
    {
      label: "Recuperación del conductor",
      tip: "Porcentaje del gasto en combustible del conductor que cubren las cuotas.",
      val: (f) => `${f.result.recuperacionPct}%`,
      num: (f) => f.ratio,
      mejor: "max",
    },
    {
      label: "Rango probable (P10–P90)",
      tip: "8 de cada 10 corridas quedaron dentro de este rango.",
      val: (f) => `${f.result.p10Pct}% – ${f.result.p90Pct}%`,
    },
    {
      label: mismas ? `Gasto del conductor solo (${filas[0].input.horizonteDias} días)` : "Gasto del conductor solo",
      val: (f) => fmtL(f.result.gastoSoloConductorL),
      num: (f) => f.result.gastoSoloConductorL,
      mejor: "min",
    },
    {
      label: "Gasto con pasajeros",
      val: (f) => fmtL(f.result.gastoNetoConductorL),
      num: (f) => f.result.gastoNetoConductorL,
      mejor: "min",
    },
    {
      label: "Cuota para cubrir el 100%",
      val: (f) => (f.cuota100 === null ? "—" : `L ${f.cuota100}`),
      num: (f) => f.cuota100 ?? Number.POSITIVE_INFINITY,
      mejor: "min",
    },
    {
      label: "Combustible ahorrado",
      val: (f) => `${f.result.galonesAhorrados} gal`,
      num: (f) => f.result.galonesAhorrados,
      mejor: "max",
    },
    { label: "CO₂ evitado", val: (f) => `${f.result.co2EvitadoKg} kg`, num: (f) => f.result.co2EvitadoKg, mejor: "max" },
    {
      label: "Ahorro del pasajero",
      val: (f) => fmtL(f.result.ahorroPasajeroL),
      num: (f) => f.result.ahorroPasajeroL,
      mejor: mismas ? undefined : "max",
    },
  ];

  const celdas = (fila: (typeof filasTabla)[number]) => {
    let mejorValor: number | null = null;
    if (fila.num && fila.mejor) {
      const valores = filas.map(fila.num);
      // Solo se resalta si hay diferencia real entre los escenarios
      if (Math.max(...valores) !== Math.min(...valores)) {
        mejorValor = fila.mejor === "max" ? Math.max(...valores) : Math.min(...valores);
      }
    }
    return filas
      .map((f) => {
        const destacado = mejorValor !== null && fila.num!(f) === mejorValor;
        return `<td class="${destacado ? "is-best" : ""}">${fila.val(f)}</td>`;
      })
      .join("");
  };

  return `
    <div class="answer-card">
      <span class="answer-eyebrow">Recomendación ${esConductor ? "para el conductor" : "para el pasajero"}</span>
      ${recomendacion}
    </div>

    <div class="panel">
      <h2 class="panel-title">Resultados lado a lado</h2>
      <p class="panel-sub">
        ${mismas ? esc(resumenCondiciones(comp.filas[0].cond)) : "Cada escenario con sus propias condiciones"}
        · ${comp.filas[0].result.iteraciones.toLocaleString("es-HN")} corridas por ${mismas ? "vehículo" : "escenario"}.
        En verde, el mejor valor de cada fila.
      </p>
      <div class="table-scroll">
        <table class="comp-table">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Indicador</span></th>
              ${filas.map((f) => `<th scope="col">${esc(f.nombre)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${filasTabla
              .map(
                (fila) => `
              <tr>
                <th scope="row">${fila.label}${fila.tip ? ` ${info(fila.tip)}` : ""}</th>
                ${celdas(fila)}
              </tr>`,
              )
              .join("")}
            <tr>
              <th scope="row"></th>
              ${filas
                .map(
                  (f) =>
                    `<td><button type="button" class="btn btn-secondary comp-use-btn" data-comp-use="${f.esc.id}">Usar en Simular</button></td>`,
                )
                .join("")}
            </tr>
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderComparar(root: HTMLElement): void {
  asegurarEscenariosComparacion();
  const all = getAllVehicles();
  const mismas = state.compMismas;
  const validos = escenariosValidos();
  const comp = ultimaComparacion;
  const listo = validos.length >= 2;
  const pendiente = !!comp && comp.firma !== firmaComparacion();
  const puedeAgregar = state.compEscenarios.length < MAX_COMPARAR;
  const idsElegidos = state.compEscenarios.map((e) => e.vehiculoId);
  const disponiblesMismas = all.filter((v) => !idsElegidos.includes(v.id));
  const datalistTodos = `
    <datalist id="comp-veh-list-all">
      ${all.map((v) => `<option value="${esc(etiquetaVehiculo(v))}"></option>`).join("")}
    </datalist>`;

  const configMismas = `
    <div class="comp-mismas">
      <div class="comp-box">
        <h3 class="comp-box-title">Condiciones para todos</h3>
        ${renderEditorCondiciones(state.compComun!, "comun")}
      </div>
      <div class="comp-box">
        <h3 class="comp-box-title">Vehículos (hasta ${MAX_COMPARAR})</h3>
        <div class="comp-veh-list">
          ${validos
            .map(
              (x) => `
            <div class="comp-veh-row">
              <div class="comp-veh-row-head">
                <strong>${esc(etiquetaVehiculo(x.veh))}</strong>
                <span class="comp-veh-row-btns">
                  ${
                    puedeAgregar
                      ? `<button type="button" class="text-link" data-comp-dup="${x.esc.id}" title="Agrega una copia para probar otro rendimiento o combustible">Duplicar</button>`
                      : ""
                  }
                  ${
                    validos.length > 1
                      ? `<button type="button" class="comp-chip-x" data-comp-remove="${x.esc.id}" aria-label="Quitar ${esc(etiquetaVehiculo(x.veh))}">×</button>`
                      : ""
                  }
                </span>
              </div>
              ${renderDatosVehiculoEscenario(x.esc, x.veh, x.base)}
            </div>`,
            )
            .join("")}
        </div>
        ${
          puedeAgregar
            ? `<div class="comp-add">
                <label class="sr-only" for="comp-veh-search">Agregar vehículo</label>
                <input id="comp-veh-search" class="input-ctrl" list="comp-veh-list" autocomplete="off"
                  placeholder="+ Agregar vehículo (marca, modelo o año)" />
                <datalist id="comp-veh-list">
                  ${disponiblesMismas.map((v) => `<option value="${esc(etiquetaVehiculo(v))}"></option>`).join("")}
                </datalist>
              </div>`
            : `<p class="field-hint">Máximo ${MAX_COMPARAR} vehículos.</p>`
        }
      </div>
    </div>`;

  const configDistintas = `
    <div class="comp-esc-grid">
      ${validos
        .map(
          (x, i) => `
        <div class="comp-box comp-esc-card">
          <div class="comp-esc-head">
            <h3 class="comp-box-title">Escenario ${i + 1}</h3>
            ${
              validos.length > 1
                ? `<button type="button" class="comp-chip-x" data-comp-remove="${x.esc.id}" aria-label="Quitar escenario ${i + 1}">×</button>`
                : ""
            }
          </div>
          <div class="field-group">
            <label class="field-label" for="comp-veh-${x.esc.id}">Vehículo</label>
            <input id="comp-veh-${x.esc.id}" class="input-ctrl" list="comp-veh-list-all" autocomplete="off"
              data-comp-veh="${x.esc.id}" value="${esc(etiquetaVehiculo(x.veh))}" />
          </div>
          ${renderDatosVehiculoEscenario(x.esc, x.veh, x.base)}
          ${renderEditorCondiciones(x.cond, String(x.esc.id))}
        </div>`,
        )
        .join("")}
      ${
        puedeAgregar
          ? `<button type="button" class="comp-add-esc" id="comp-add-esc">
              <span class="comp-add-esc-plus" aria-hidden="true">+</span>
              Agregar escenario
              <span class="comp-muted">Copia el último para que cambies solo lo que quieras</span>
            </button>`
          : ""
      }
    </div>
    ${datalistTodos}`;

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="res-title">Comparar escenarios</h1>
        <p class="res-sub">Compara hasta ${MAX_COMPARAR} vehículos o escenarios. Usa las mismas condiciones para todos, o cámbialas en cada uno.</p>
      </div>
    </div>

    <div class="panel comp-setup">
      <div class="comp-mode-row">
        <span class="field-label" style="margin:0">Condiciones</span>
        <div class="route-mode-tabs" role="group" aria-label="Condiciones de la comparación">
          <button type="button" class="mini-seg ${mismas ? "is-active" : ""}" data-comp-mode="mismas" aria-pressed="${mismas}">Distintos autos</button>
          <button type="button" class="mini-seg ${!mismas ? "is-active" : ""}" data-comp-mode="distintas" aria-pressed="${!mismas}">Distintos escenarios</button>
        </div>
      </div>

      ${mismas ? configMismas : configDistintas}

      <p class="field-hint comp-adv-note">
        Se usan los precios de combustible y los parámetros avanzados del simulador.
      </p>

      <button type="button" class="btn btn-primary btn-full" id="btn-comparar" ${listo ? "" : "disabled"}>
        ${listo ? `Comparar ${validos.length} ${mismas ? "vehículos" : "escenarios"}` : `Agrega al menos otro ${mismas ? "vehículo" : "escenario"} para comparar`}
      </button>
    </div>

    <div class="results-stack comp-results ${pendiente ? "is-stale" : ""}" id="comp-results">
      ${
        pendiente
          ? `<div class="stale-banner" role="status">
              <span>Cambiaste vehículos o condiciones desde la última comparación (${esc(comp!.hora)}).</span>
              ${listo ? `<button type="button" class="btn btn-primary" id="btn-comparar-banner">Comparar de nuevo</button>` : ""}
            </div>`
          : ""
      }
      ${
        comp && comp.filas.length >= 2
          ? renderResultadosComparacion(comp)
          : `<div class="panel comp-empty">
              <p>${listo ? "Presiona «Comparar» para simular." : `Agrega otro ${mismas ? "vehículo" : "escenario"} arriba para empezar.`}</p>
            </div>`
      }
    </div>
  `;

  // --- Ejecutar comparacion ---
  const comparar = () => {
    if (escenariosValidos().length < 2) return;
    ejecutarComparacion();
    showToast(`Comparación lista: ${escenariosValidos().length} ${state.compMismas ? "vehículos" : "escenarios"} simulados`);
    render();
    document.getElementById("comp-results")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  document.getElementById("btn-comparar")?.addEventListener("click", comparar);
  document.getElementById("btn-comparar-banner")?.addEventListener("click", comparar);

  // --- Modo: condiciones iguales o distintas ---
  root.querySelectorAll<HTMLButtonElement>("[data-comp-mode]").forEach((b) => {
    b.addEventListener("click", () => {
      const nuevoMismas = b.dataset.compMode === "mismas";
      if (nuevoMismas === state.compMismas) return;
      if (nuevoMismas) {
        // Vuelve a un solo bloque de condiciones (las del primer escenario) y sin vehiculos repetidos
        state.compComun = { ...(state.compEscenarios[0]?.cond ?? state.compComun ?? condicionesDesdeSimulador()) };
        // Se quitan duplicados exactos (mismo carro y mismos datos editados)
        const vistos = new Set<string>();
        state.compEscenarios = state.compEscenarios.filter((e) => {
          const clave = `${e.vehiculoId}|${JSON.stringify(escenarioEditado(e) ? e.vehEdit : {})}`;
          if (vistos.has(clave)) return false;
          vistos.add(clave);
          return true;
        });
      } else {
        // Cada escenario arranca con las condiciones comunes, para cambiar solo lo necesario
        state.compEscenarios = state.compEscenarios.map((e) => ({ ...e, cond: { ...state.compComun! } }));
      }
      state.compMismas = nuevoMismas;
      persistState();
      render();
    });
  });

  // --- Editor de condiciones (comun o por escenario) ---
  const condObjetivo = (el: HTMLElement): CondicionesComp | null => {
    const target = el.closest<HTMLElement>("[data-cp-target]")?.dataset.cpTarget;
    if (!target) return null;
    if (target === "comun") return state.compComun;
    return state.compEscenarios.find((e) => String(e.id) === target)?.cond ?? null;
  };

  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-cp]").forEach((el) => {
    el.addEventListener("change", () => {
      const c = condObjetivo(el);
      if (!c) return;
      const valorNum = Number(el.value);
      switch (el.dataset.cp) {
        case "deptoId": {
          c.deptoId = el.value;
          const d = DEPARTAMENTOS_RUTAS.find((x) => x.id === el.value);
          if (d && d.lugares.length >= 2) {
            c.origenId = d.rutasRapidas[0]?.origenId ?? d.lugares[0].id;
            c.destinoId = d.rutasRapidas[0]?.destinoId ?? d.lugares[1].id;
          }
          break;
        }
        case "origenId":
          if (el.value === c.destinoId) c.destinoId = c.origenId;
          c.origenId = el.value;
          break;
        case "destinoId":
          if (el.value === c.origenId) c.origenId = c.destinoId;
          c.destinoId = el.value;
          break;
        case "franjaId":
          c.franjaId = el.value;
          break;
        case "idaYVuelta":
          c.idaYVuelta = (el as HTMLInputElement).checked;
          break;
        case "cuotaPasajeroL":
          if (Number.isFinite(valorNum) && valorNum >= 10 && valorNum <= 300) c.cuotaPasajeroL = Math.round(valorNum);
          else showToast("La cuota debe estar entre L 10 y L 300");
          break;
        case "horizonteDias":
          if (Number.isFinite(valorNum) && valorNum >= 5 && valorNum <= 60) c.horizonteDias = Math.round(valorNum);
          else showToast("Los días deben estar entre 5 y 60");
          break;
        case "distanciaManualKm":
          if (Number.isFinite(valorNum) && valorNum >= 1 && valorNum <= 80) c.distanciaManualKm = Math.round(valorNum * 10) / 10;
          else showToast("La distancia debe estar entre 1 y 80 km");
          break;
      }
      persistState();
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-cp-rmode]").forEach((b) => {
    b.addEventListener("click", () => {
      const c = condObjetivo(b);
      if (!c) return;
      c.routeMode = b.dataset.cpRmode as "lugares" | "manual";
      persistState();
      render();
    });
  });

  // --- Vehiculos ---
  const search = document.getElementById("comp-veh-search") as HTMLInputElement | null;
  search?.addEventListener("change", () => {
    const v = buscarVehiculo(search.value, disponiblesMismas);
    if (!v) {
      if (search.value.trim()) showToast("Elige un vehículo de la lista");
      return;
    }
    state.compEscenarios = [...state.compEscenarios, nuevoEscenario(v.id, state.compComun!)].slice(0, MAX_COMPARAR);
    persistState();
    render();
  });

  root.querySelectorAll<HTMLInputElement>("[data-comp-veh]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const e = state.compEscenarios.find((x) => String(x.id) === inp.dataset.compVeh);
      const v = buscarVehiculo(inp.value);
      if (!e) return;
      if (v && v.id !== e.vehiculoId) {
        e.vehiculoId = v.id;
        e.vehEdit = undefined; // los datos editados eran del carro anterior
        persistState();
      } else if (!v) {
        showToast("Elige un vehículo de la lista");
      }
      render();
    });
  });

  document.getElementById("comp-add-esc")?.addEventListener("click", () => {
    const ultimo = state.compEscenarios[state.compEscenarios.length - 1];
    const base = ultimo ?? nuevoEscenario(state.vehiculoId, state.compComun!);
    state.compEscenarios = [...state.compEscenarios, nuevoEscenario(base.vehiculoId, base.cond, base.vehEdit)].slice(
      0,
      MAX_COMPARAR,
    );
    persistState();
    render();
  });

  // --- Datos del carro editados solo en un escenario ---
  const escDe = (el: HTMLElement): EscenarioComp | undefined => {
    const id = el.closest<HTMLElement>("[data-cv-target]")?.dataset.cvTarget;
    return state.compEscenarios.find((e) => String(e.id) === id);
  };

  root.querySelectorAll<HTMLButtonElement>("[data-cv-toggle]").forEach((b) => {
    b.addEventListener("click", () => {
      const e = escDe(b);
      if (!e) return;
      state.compEditAbierto = state.compEditAbierto === e.id ? null : e.id;
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-cv-reset]").forEach((b) => {
    b.addEventListener("click", () => {
      const e = escDe(b);
      if (!e) return;
      e.vehEdit = undefined;
      persistState();
      render();
    });
  });

  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-cv]").forEach((el) => {
    el.addEventListener("change", () => {
      const e = escDe(el);
      const base = e ? getAllVehicles().find((v) => v.id === e.vehiculoId) : undefined;
      if (!e || !base) return;
      const edit: EscenarioComp["vehEdit"] = { ...e.vehEdit };
      if (el.dataset.cv === "km") {
        const val = Number(el.value);
        if (Number.isFinite(val) && val >= 3 && val <= 150) edit.km_gal_ciudad = Math.round(val * 100) / 100;
        else showToast("El rendimiento debe estar entre 3 y 150 km/gal");
      } else {
        edit.combustible_nombre = el.value as CombustibleNombre;
      }
      // Si vuelve al dato del carro, deja de contar como editado
      if (edit.km_gal_ciudad !== undefined && Math.abs(edit.km_gal_ciudad - base.km_gal_ciudad) < 0.005) delete edit.km_gal_ciudad;
      if (edit.combustible_nombre === base.combustible_nombre) delete edit.combustible_nombre;
      e.vehEdit = edit.km_gal_ciudad === undefined && edit.combustible_nombre === undefined ? undefined : edit;
      persistState();
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-comp-dup]").forEach((b) => {
    b.addEventListener("click", () => {
      const e = state.compEscenarios.find((x) => String(x.id) === b.dataset.compDup);
      if (!e || state.compEscenarios.length >= MAX_COMPARAR) return;
      const copia = nuevoEscenario(e.vehiculoId, e.cond, e.vehEdit);
      state.compEscenarios = [...state.compEscenarios, copia];
      state.compEditAbierto = copia.id; // abre el editor de la copia para cambiar el dato
      persistState();
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-comp-remove]").forEach((b) => {
    b.addEventListener("click", () => {
      state.compEscenarios = state.compEscenarios.filter((e) => String(e.id) !== b.dataset.compRemove);
      persistState();
      render();
    });
  });

  // --- Llevar un escenario al simulador (vehiculo + condiciones) ---
  root.querySelectorAll<HTMLButtonElement>("[data-comp-use]").forEach((b) => {
    b.addEventListener("click", () => {
      const fila = ultimaComparacion?.filas.find((f) => String(f.esc.id) === b.dataset.compUse);
      if (!fila) return;
      const c = fila.cond;
      state.vehiculoId = fila.veh.id;
      state.deptoId = c.deptoId;
      state.routeMode = c.routeMode;
      state.origenId = c.origenId;
      state.destinoId = c.destinoId;
      state.distanciaManualKm = c.distanciaManualKm;
      state.idaYVuelta = c.idaYVuelta;
      state.cuotaPasajeroL = c.cuotaPasajeroL;
      state.horizonteDias = c.horizonteDias;
      state.franjaId = c.franjaId;
      persistState();
      ejecutarSimulacion();
      showToast(
        fila.editado
          ? "Escenario cargado. Los datos del carro editados solo en la comparación no pasan al simulador."
          : "Escenario cargado en el simulador",
      );
      navigate("simulador");
    });
  });
}

// ============================================================================
// VISTA 4: ESCENARIOS Y VARIABLES ESTOCÁSTICAS (LAW, 2015)
// ============================================================================
function renderEscenarios(root: HTMLElement): void {
  // Textos de las tarjetas generados desde los parametros reales del modelo (montecarlo.ts + estado)
  const prob2Pct = 100 - state.prob0Pct - state.prob1Pct;
  const congestionTxt = FRANJAS_HORARIAS.map((f) => `${f.corto} ${f.moda.toFixed(2)}×`).join(" · ");
  const franjaEjemplo = FRANJAS_HORARIAS.find((f) => f.id === "pico_pm") ?? FRANJAS_HORARIAS[0];
  const recargos = FRANJAS_HORARIAS.map((f) => Math.round(f.recargoUberPct * 100));
  const variacionTxt = (Object.values(COMBUSTIBLES_SEN_2026) as Array<(typeof COMBUSTIBLES_SEN_2026)[CombustibleNombre]>)
    .map((c) => `${c.nombre === "Gasolina Regular" ? "Reg." : c.nombre === "Gasolina Superior" ? "Sup." : "Diésel"} ±L ${c.variacionSemanalStdL.toFixed(2)}`)
    .join(" · ");
  const corridasTxt = state.iteraciones.toLocaleString("es-HN");

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="res-title">Cómo funciona el modelo</h1>
        <p class="res-sub">
          Variables aleatorias de la simulación Monte Carlo (Law, 2015) y comparación de escenarios entre combustibles.
        </p>
      </div>
      <button type="button" class="btn btn-primary" id="btn-back-sim">Ajustar en simulador</button>
    </div>

    <div class="stoch-grid">
      <article class="stoch-card">
        <span class="badge badge-emerald" style="align-self:flex-start">Distribución discreta</span>
        <h3>Disponibilidad de pasajeros</h3>
        <div class="stoch-param">0 pas. (${state.prob0Pct}%) · 1 pas. (${state.prob1Pct}%) · 2 pas. (${prob2Pct}%)</div>
        <p class="stoch-desc">Cuántos pasajeros de la misma zona coinciden cada jornada en el trayecto. Editable en «Parámetros avanzados».</p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-amber" style="align-self:flex-start">Distribución triangular</span>
        <h3>Congestión vial por horario</h3>
        <div class="stoch-param">${esc(congestionTxt)}</div>
        <p class="stoch-desc">
          Valor más probable (moda) por franja; cada una con mínimo y máximo
          (p. ej. ${esc(franjaEjemplo.corto)}: ${franjaEjemplo.min.toFixed(2)} / ${franjaEjemplo.moda.toFixed(2)} / ${franjaEjemplo.max.toFixed(2)}).
          Multiplica el consumo según el rendimiento en ciudad.
        </p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-slate" style="align-self:flex-start">Normal truncada</span>
        <h3>Tarifa referencia Taxi / Uber</h3>
        <div class="stoch-param">Media de la ruta + recargo ${Math.min(...recargos)}%–${Math.max(...recargos)}% según franja</div>
        <p class="stoch-desc">
          σ = L ${UBER_SIGMA_L}, truncada a ±${Math.round(UBER_TRUNC_PCT * 100)}% de la media.
          Referencia para estimar el ahorro de cada pasajero.
        </p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-emerald" style="align-self:flex-start">Serie SEN Honduras 2026</span>
        <h3>Variación semanal combustible</h3>
        <div class="stoch-param">${esc(variacionTxt)} / galón</div>
        <p class="stoch-desc">
          Desviación estándar del cambio semanal (cada 5 jornadas), con tope de ±${Math.round(TOPE_VARIACION_PRECIO_PCT * 100)}%
          sobre el precio inicial.
        </p>
      </article>
    </div>

    <div class="panel how-panel">
      <h2 class="panel-title">Qué pasa en cada corrida</h2>
      <p class="panel-sub">El simulador repite este proceso ${corridasTxt} veces con valores aleatorios distintos.</p>
      <ol class="home-steps">
        ${PASOS_MODELO.map(
          (p, i) => `
          <li class="home-step">
            <span class="home-step-num">${i + 1}</span>
            <h3>${p.titulo}</h3>
            <p>${p.texto}</p>
          </li>`,
        ).join("")}
      </ol>
    </div>

    <div class="panel how-compare-cta">
      <div>
        <h2 class="panel-title">¿Comparación de escenarios</h2>
        <p class="panel-sub" style="margin:0">
          En 'Comparar' puedes simular con hasta 3 vehículos o escenarios (con las mismas condiciones o distintas) y observa cual te conviene.
        </p>
      </div>
      <button type="button" class="btn btn-secondary" id="btn-go-comparar">Comparar</button>
    </div>

    <div class="legal-strip" style="margin-top:1.1rem">
      <span>
        <strong>Datos locales (localStorage):</strong> Los vehículos agregados o editados, precios ajustados y parámetros se guardan en su navegador para no alterar la base de datos compartida.
      </span>
    </div>
  `;

  document.getElementById("btn-back-sim")?.addEventListener("click", () => {
    state.pasoAbierto = 3;
    state.avanzadoAbierto = true;
    navigate("simulador");
  });
  document.getElementById("btn-go-comparar")?.addEventListener("click", () => navigate("comparar"));
}

// ============================================================================
// ROUTER & SHELL CONTROLS
// ============================================================================
function navigate(view: ViewId): void {
  state.view = view;
  state.confirmDeleteVehId = null;
  state.confirmRestoreAll = false;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function render(): void {
  updateHeaderAndNav();
  const root = document.getElementById("app-root")!;
  // El inicio usa secciones de ancho completo (hero), sin el padding/max-width del resto de vistas
  root.classList.toggle("is-home", state.view === "inicio");
  if (state.view === "inicio") renderInicio(root);
  else if (state.view === "simulador") renderSimulador(root);
  else if (state.view === "comparar") renderComparar(root);
  else if (state.view === "catalogo") renderCatalogo(root);
  else if (state.view === "agregar") renderAgregarVehiculo(root);
  else renderEscenarios(root);
  renderVehicleEditModal();
}

function applyFuelPreset(fuel: CombustibleNombre): Vehiculo {
  const v = findDefaultByFuel(fuel);
  state.vehiculoId = v.id;
  if (fuel === "Gasolina Regular") {
    state.origenId = "kennedy";
    state.destinoId = "unah";
    state.cuotaPasajeroL = 15;
    state.franjaId = "pico_am";
  } else if (fuel === "Gasolina Superior") {
    state.origenId = "res_honduras";
    state.destinoId = "morazan";
    state.cuotaPasajeroL = 25;
    state.franjaId = "pico_pm";
  } else {
    state.origenId = "hatillo";
    state.destinoId = "metropolis";
    state.cuotaPasajeroL = 30;
    state.franjaId = "pico_am";
  }
  state.deptoId = "fm";
  state.routeMode = "lugares";
  return v;
}

function init(): void {
  const params = new URLSearchParams(window.location.search);

  // Navigation tabs (Desktop + Mobile)
  document.querySelectorAll<HTMLButtonElement>(".nav-tab, .mob-tab").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.view as ViewId));
  });
  const brandHome = document.getElementById("brand-home");
  brandHome?.addEventListener("click", () => navigate("inicio"));
  brandHome?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      navigate("inicio");
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && state.editModalVehId !== null) {
      closeVehicleEditor();
    }
  });

  // Viewport toggle (Desktop 1440px vs Mobile 390px frame)
  const stageOuter = document.getElementById("stage-outer")!;
  const deviceShell = document.getElementById("device-shell")!;
  const setViewport = (vp: "desktop" | "mobile") => {
    state.viewport = vp;
    document.querySelectorAll<HTMLButtonElement>(".vp-btn").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.vp === vp);
    });
    stageOuter.classList.toggle("is-mobile-stage", vp === "mobile");
    deviceShell.classList.toggle("is-mobile", vp === "mobile");
    deviceShell.classList.toggle("is-desktop", vp === "desktop");
  };

  document.querySelectorAll<HTMLButtonElement>(".vp-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setViewport(btn.dataset.vp as "desktop" | "mobile");
      render();
    });
  });

  // Quick fuel demo switcher (Regular / Superior / Diesel)
  document.querySelectorAll<HTMLButtonElement>(".fd-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const fuel = btn.dataset.fuelDemo as CombustibleNombre;
      const v = applyFuelPreset(fuel);
      ejecutarSimulacion();
      showToast(`Ejemplo cargado: ${v.marca} ${v.modelo} (${fuel})`);
      navigate("simulador");
    });
  });

  // Deep-link query params (?view=catalogo&fuel=diesel&vp=mobile&hidebar=1&scroll=results)
  // La barra de presentacion de mockups (Escritorio/Movil, ejemplos) solo aparece con ?demo=1
  if (params.get("demo") === "1" && params.get("hidebar") !== "1") {
    document.getElementById("preview-bar")!.hidden = false;
    document.body.classList.add("has-demo-bar");
  }
  if (params.get("hidebar") === "1") {
    document.getElementById("preview-bar")!.hidden = true;
    document.body.classList.add("is-capture-mode");
  }
  const qFuel = (params.get("fuel") ?? "").toLowerCase();
  if (qFuel === "regular") applyFuelPreset("Gasolina Regular");
  else if (qFuel === "superior") applyFuelPreset("Gasolina Superior");
  else if (qFuel === "diesel") applyFuelPreset("Diésel");

  const qVp = params.get("vp");
  if (qVp === "mobile" || qVp === "desktop") {
    setViewport(qVp);
  }

  const qView = params.get("view") as ViewId | null;
  if (qView && VIEW_IDS.includes(qView)) {
    state.view = qView;
  }

  if (params.get("focus") === "results") {
    document.body.classList.add("is-results-only");
  }

  render();
}

init();
