import rawDb from "../data/vehiculos_ecofuel.json";
import {
  COMBUSTIBLES_SEN_2026,
  FRANJAS_HORARIAS,
  type CategoriaVehiculo,
  type CombustibleNombre,
  type Vehiculo,
} from "../shared/montecarlo.ts";
import { DEPARTAMENTOS_RUTAS } from "../data/rutas.ts";

export const CUSTOM_VEH_KEY = "ecofuel_custom_vehicles_v1";
export const VEH_OVERRIDES_KEY = "ecofuel_vehicle_overrides_v1";
export const APP_STATE_KEY = "ecofuel_app_state_v1";

export const VALID_FUELS = Object.keys(COMBUSTIBLES_SEN_2026) as CombustibleNombre[];
export const VALID_CATEGORIES: CategoriaVehiculo[] = [
  "Compacto",
  "Turismo",
  "SUV",
  "Pick-up",
  "Híbrido",
];

export type VehOverride = Partial<
  Pick<
    Vehiculo,
    | "marca"
    | "modelo"
    | "anio"
    | "categoria"
    | "motor_litros"
    | "cilindros"
    | "transmision"
    | "combustible_nombre"
    | "km_gal_ciudad"
    | "km_gal_carretera"
    | "km_gal_combinado"
  >
>;

export interface CondicionesRuta {
  deptoId: string;
  routeMode: "lugares" | "manual";
  origenId: string;
  destinoId: string;
  distanciaManualKm: number;
}

export interface CondicionesComp extends CondicionesRuta {
  idaYVuelta: boolean;
  cuotaPasajeroL: number;
  horizonteDias: number;
  franjaId: string;
}

export interface EscenarioComp {
  id: number;
  vehiculoId: number;
  cond: CondicionesComp;
  /** Datos del carro editados SOLO para este escenario (no tocan el carro en el resto de la app). */
  vehEdit?: Pick<VehOverride, "km_gal_ciudad" | "combustible_nombre">;
}

export interface PersistedAppState {
  rol: "conductor" | "pasajero";
  vehiculoId: number;
  deptoId: string;
  routeMode: "lugares" | "manual";
  origenId: string;
  destinoId: string;
  distanciaManualKm: number;
  idaYVuelta: boolean;
  preciosCombustible: Record<CombustibleNombre, number>;
  cuotaPasajeroL: number;
  horizonteDias: number;
  franjaId: string;
  /** Viaje de vuelta (solo si idaYVuelta): franja horaria y cuota propias. */
  franjaVueltaId: string;
  cuotaVueltaL: number;
  prob0Pct: number;
  prob1Pct: number;
  iteraciones: number;
  factorEvitadoPct: number;
  uberOverrides: Record<string, number>;
  compMismas: boolean;
  compComun: CondicionesComp | null;
  compEscenarios: EscenarioComp[];
}

const KM_PER_MILE = 1.60934;

// Base de datos inmutable: nunca se modifica en memoria ni en disco para no afectar a otros usuarios.
export const baseVehicles: readonly Vehiculo[] = Object.freeze(
  (rawDb.vehiculos as Vehiculo[]).map((v) => Object.freeze({ ...v })),
);

function isValidFuel(val: unknown): val is CombustibleNombre {
  return typeof val === "string" && val in COMBUSTIBLES_SEN_2026;
}

function isValidCategory(val: unknown): val is CategoriaVehiculo {
  return typeof val === "string" && (VALID_CATEGORIES as string[]).includes(val);
}

function clampNum(val: unknown, min: number, max: number): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  if (n < min || n > max) return undefined;
  return n;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sanitizeCustomVehicle(raw: unknown): Vehiculo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = Number(r.id);
  if (!Number.isFinite(id) || id <= 0) return null;

  const marca = typeof r.marca === "string" && r.marca.trim() ? r.marca.trim() : "Mi Vehículo";
  const modelo = typeof r.modelo === "string" && r.modelo.trim() ? r.modelo.trim() : "Personalizado";
  const anio = Math.round(clampNum(r.anio, 1985, 2027) ?? 2018);
  const categoria: CategoriaVehiculo = isValidCategory(r.categoria) ? r.categoria : "Turismo";
  const motor = round1(clampNum(r.motor_litros, 0.6, 8.5) ?? 1.6);
  const cilindros = Math.round(clampNum(r.cilindros, 2, 12) ?? (motor >= 3.0 ? 6 : 4));
  const transmision =
    typeof r.transmision === "string" && r.transmision.trim() ? r.transmision.trim() : "Automática";
  const fuel: CombustibleNombre = isValidFuel(r.combustible_nombre)
    ? r.combustible_nombre
    : "Gasolina Regular";
  const combRef = COMBUSTIBLES_SEN_2026[fuel];

  const kmCombinado = round1(clampNum(r.km_gal_combinado, 3, 150) ?? 40);
  const kmCiudad = round2(clampNum(r.km_gal_ciudad, 3, 150) ?? round1(kmCombinado * 0.88));
  const kmCarretera = round2(clampNum(r.km_gal_carretera, 3, 150) ?? round1(kmCombinado * 1.15));

  return {
    id,
    marca,
    modelo,
    anio,
    categoria,
    motor_litros: motor,
    cilindros,
    transmision,
    combustible_id: combRef.id,
    combustible_nombre: fuel,
    km_gal_ciudad: kmCiudad,
    km_gal_carretera: kmCarretera,
    km_gal_combinado: kmCombinado,
    mpg_ciudad: round1(kmCiudad / KM_PER_MILE),
    mpg_carretera: round1(kmCarretera / KM_PER_MILE),
    mpg_combinado: round1(kmCombinado / KM_PER_MILE),
    co2_g_por_km: round1((combRef.factorCo2KgPorGalon * 1000) / Math.max(1, kmCombinado)),
    fuente: typeof r.fuente === "string" && r.fuente.trim() ? r.fuente : "Ingresado por usuario",
    epa_vehicle_id: null,
    esPersonalizado: true,
  };
}

function sanitizeOverride(raw: unknown): VehOverride | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: VehOverride = {};

  if (typeof r.marca === "string" && r.marca.trim()) out.marca = r.marca.trim();
  if (typeof r.modelo === "string" && r.modelo.trim()) out.modelo = r.modelo.trim();
  const anio = clampNum(r.anio, 1985, 2027);
  if (anio !== undefined) out.anio = Math.round(anio);
  if (isValidCategory(r.categoria)) out.categoria = r.categoria;
  const motor = clampNum(r.motor_litros, 0.6, 8.5);
  if (motor !== undefined) out.motor_litros = round1(motor);
  const cil = clampNum(r.cilindros, 2, 12);
  if (cil !== undefined) out.cilindros = Math.round(cil);
  if (typeof r.transmision === "string" && r.transmision.trim()) out.transmision = r.transmision.trim();
  if (isValidFuel(r.combustible_nombre)) out.combustible_nombre = r.combustible_nombre;

  const kmCiudad = clampNum(r.km_gal_ciudad, 3, 150);
  if (kmCiudad !== undefined) out.km_gal_ciudad = round2(kmCiudad);
  const kmCarretera = clampNum(r.km_gal_carretera, 3, 150);
  if (kmCarretera !== undefined) out.km_gal_carretera = round2(kmCarretera);
  const kmComb = clampNum(r.km_gal_combinado, 3, 150);
  if (kmComb !== undefined) out.km_gal_combinado = round2(kmComb);

  return Object.keys(out).length > 0 ? out : null;
}

function readStorageJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function loadCustomVehicles(): Vehiculo[] {
  const parsed = readStorageJson(CUSTOM_VEH_KEY);
  if (!Array.isArray(parsed)) return [];
  const list: Vehiculo[] = [];
  for (const item of parsed) {
    const clean = sanitizeCustomVehicle(item);
    if (clean) list.push(clean);
  }
  return list;
}

export function saveCustomVehicles(list: Vehiculo[]): void {
  writeStorageJson(CUSTOM_VEH_KEY, list);
}

export function loadVehOverrides(): Record<string, VehOverride> {
  const parsed = readStorageJson(VEH_OVERRIDES_KEY);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: Record<string, VehOverride> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const clean = sanitizeOverride(v);
    if (clean) out[k] = clean;
  }
  return out;
}

export function saveVehOverrides(overrides: Record<string, VehOverride>): void {
  writeStorageJson(VEH_OVERRIDES_KEY, overrides);
}

/** Calcula el combinado EPA (media armónica 55% ciudad / 45% carretera). */
export function calcCombinadoEpa(kmCiudad: number, kmCarretera: number): number {
  if (kmCiudad <= 0 || kmCarretera <= 0) return round2(Math.max(kmCiudad, kmCarretera, 1));
  return round2(1 / (0.55 / kmCiudad + 0.45 / kmCarretera));
}

export function recomputeDerivedMetrics(v: Vehiculo): Vehiculo {
  const combRef = COMBUSTIBLES_SEN_2026[v.combustible_nombre];
  const kmCiudad = v.km_gal_ciudad > 0 ? v.km_gal_ciudad : v.km_gal_combinado;
  const kmCarretera = v.km_gal_carretera > 0 ? v.km_gal_carretera : v.km_gal_combinado;
  const kmComb = v.km_gal_combinado > 0 ? v.km_gal_combinado : kmCiudad;
  return {
    ...v,
    combustible_id: combRef.id,
    mpg_ciudad: round1(kmCiudad / KM_PER_MILE),
    mpg_carretera: round1(kmCarretera / KM_PER_MILE),
    mpg_combinado: round1(kmComb / KM_PER_MILE),
    co2_g_por_km: round1((combRef.factorCo2KgPorGalon * 1000) / Math.max(1, kmComb)),
  };
}

export function applyOverrideToVehicle(
  v: Vehiculo,
  overrides: Record<string, VehOverride>,
): Vehiculo {
  const o = overrides[String(v.id)];
  if (!o) return v;

  const out: Vehiculo = { ...v };
  if (o.marca !== undefined) out.marca = o.marca;
  if (o.modelo !== undefined) out.modelo = o.modelo;
  if (o.anio !== undefined) out.anio = o.anio;
  if (o.categoria !== undefined) out.categoria = o.categoria;
  if (o.motor_litros !== undefined) out.motor_litros = o.motor_litros;
  if (o.cilindros !== undefined) out.cilindros = o.cilindros;
  if (o.transmision !== undefined) out.transmision = o.transmision;
  if (o.combustible_nombre !== undefined) out.combustible_nombre = o.combustible_nombre;
  if (o.km_gal_ciudad !== undefined) out.km_gal_ciudad = o.km_gal_ciudad;
  if (o.km_gal_carretera !== undefined) out.km_gal_carretera = o.km_gal_carretera;

  if (o.km_gal_combinado !== undefined) {
    out.km_gal_combinado = o.km_gal_combinado;
  } else if (o.km_gal_ciudad !== undefined || o.km_gal_carretera !== undefined) {
    out.km_gal_combinado = calcCombinadoEpa(out.km_gal_ciudad, out.km_gal_carretera);
  }

  return recomputeDerivedMetrics(out);
}

export function computeCleanOverride(orig: Vehiculo, next: VehOverride): VehOverride | null {
  const clean: VehOverride = {};

  if (next.marca !== undefined && next.marca.trim() && next.marca.trim() !== orig.marca) {
    clean.marca = next.marca.trim();
  }
  if (next.modelo !== undefined && next.modelo.trim() && next.modelo.trim() !== orig.modelo) {
    clean.modelo = next.modelo.trim();
  }
  if (next.anio !== undefined && Math.round(next.anio) !== orig.anio) {
    clean.anio = Math.round(next.anio);
  }
  if (next.categoria !== undefined && next.categoria !== orig.categoria) {
    clean.categoria = next.categoria;
  }
  if (next.motor_litros !== undefined && Math.abs(next.motor_litros - orig.motor_litros) >= 0.05) {
    clean.motor_litros = round1(next.motor_litros);
  }
  if (next.cilindros !== undefined && Math.round(next.cilindros) !== orig.cilindros) {
    clean.cilindros = Math.round(next.cilindros);
  }
  if (next.transmision !== undefined && next.transmision.trim() && next.transmision.trim() !== orig.transmision) {
    clean.transmision = next.transmision.trim();
  }
  if (next.combustible_nombre !== undefined && next.combustible_nombre !== orig.combustible_nombre) {
    clean.combustible_nombre = next.combustible_nombre;
  }
  if (next.km_gal_ciudad !== undefined && Math.abs(next.km_gal_ciudad - orig.km_gal_ciudad) >= 0.01) {
    clean.km_gal_ciudad = round2(next.km_gal_ciudad);
  }
  if (next.km_gal_carretera !== undefined && Math.abs(next.km_gal_carretera - orig.km_gal_carretera) >= 0.01) {
    clean.km_gal_carretera = round2(next.km_gal_carretera);
  }
  if (next.km_gal_combinado !== undefined && Math.abs(next.km_gal_combinado - orig.km_gal_combinado) >= 0.01) {
    clean.km_gal_combinado = round2(next.km_gal_combinado);
  }

  return Object.keys(clean).length > 0 ? clean : null;
}

function sanitizeCondiciones(raw: unknown, fallback: CondicionesComp): CondicionesComp {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const r = raw as Record<string, unknown>;
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === r.deptoId && d.disponible) ?? DEPARTAMENTOS_RUTAS[0];
  const validPlaceIds = new Set(depto.lugares.map((l) => l.id));
  const defaultOrig = depto.rutasRapidas[0]?.origenId ?? depto.lugares[0]?.id ?? "kennedy";
  const defaultDest = depto.rutasRapidas[0]?.destinoId ?? depto.lugares[1]?.id ?? "unah";

  let origenId = typeof r.origenId === "string" && validPlaceIds.has(r.origenId) ? r.origenId : defaultOrig;
  let destinoId = typeof r.destinoId === "string" && validPlaceIds.has(r.destinoId) ? r.destinoId : defaultDest;
  if (origenId === destinoId && depto.lugares.length >= 2) {
    destinoId = depto.lugares.find((l) => l.id !== origenId)?.id ?? destinoId;
  }

  const franjaId =
    typeof r.franjaId === "string" && FRANJAS_HORARIAS.some((f) => f.id === r.franjaId)
      ? r.franjaId
      : fallback.franjaId;

  return {
    deptoId: depto.id,
    routeMode: r.routeMode === "manual" ? "manual" : "lugares",
    origenId,
    destinoId,
    distanciaManualKm: round1(clampNum(r.distanciaManualKm, 1, 80) ?? fallback.distanciaManualKm),
    idaYVuelta: typeof r.idaYVuelta === "boolean" ? r.idaYVuelta : fallback.idaYVuelta,
    cuotaPasajeroL: Math.round(clampNum(r.cuotaPasajeroL, 10, 300) ?? fallback.cuotaPasajeroL),
    horizonteDias: Math.round(clampNum(r.horizonteDias, 5, 60) ?? fallback.horizonteDias),
    franjaId,
  };
}

export function loadPersistedAppState(): Partial<PersistedAppState> {
  const parsed = readStorageJson(APP_STATE_KEY);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const r = parsed as Record<string, unknown>;
  const out: Partial<PersistedAppState> = {};

  if (r.rol === "conductor" || r.rol === "pasajero") out.rol = r.rol;
  const vehId = Number(r.vehiculoId);
  if (Number.isFinite(vehId) && vehId > 0) out.vehiculoId = vehId;

  const defaultCond: CondicionesComp = {
    deptoId: "fm",
    routeMode: "lugares",
    origenId: "kennedy",
    destinoId: "unah",
    distanciaManualKm: 8.4,
    idaYVuelta: true,
    cuotaPasajeroL: 15,
    horizonteDias: 20,
    franjaId: "pico_am",
  };
  const cond = sanitizeCondiciones(r, defaultCond);
  out.deptoId = cond.deptoId;
  out.routeMode = cond.routeMode;
  out.origenId = cond.origenId;
  out.destinoId = cond.destinoId;
  out.distanciaManualKm = cond.distanciaManualKm;
  out.idaYVuelta = cond.idaYVuelta;
  out.cuotaPasajeroL = cond.cuotaPasajeroL;
  out.horizonteDias = cond.horizonteDias;
  out.franjaId = cond.franjaId;
  if (typeof r.franjaVueltaId === "string" && FRANJAS_HORARIAS.some((f) => f.id === r.franjaVueltaId)) {
    out.franjaVueltaId = r.franjaVueltaId;
  }
  const cuotaVuelta = clampNum(r.cuotaVueltaL, 10, 300);
  if (cuotaVuelta !== undefined) out.cuotaVueltaL = Math.round(cuotaVuelta);

  if (r.preciosCombustible && typeof r.preciosCombustible === "object") {
    const pRaw = r.preciosCombustible as Record<string, unknown>;
    const prices: Record<CombustibleNombre, number> = {
      "Gasolina Regular": COMBUSTIBLES_SEN_2026["Gasolina Regular"].precioSenDefault,
      "Gasolina Superior": COMBUSTIBLES_SEN_2026["Gasolina Superior"].precioSenDefault,
      "Diésel": COMBUSTIBLES_SEN_2026["Diésel"].precioSenDefault,
    };
    for (const fuel of VALID_FUELS) {
      const val = clampNum(pRaw[fuel], 50, 200);
      if (val !== undefined) prices[fuel] = round2(val);
    }
    out.preciosCombustible = prices;
  }

  const p0 = clampNum(r.prob0Pct, 0, 100);
  const p1 = clampNum(r.prob1Pct, 0, 100);
  if (p0 !== undefined && p1 !== undefined && Math.round(p0) + Math.round(p1) <= 100) {
    out.prob0Pct = Math.round(p0);
    out.prob1Pct = Math.round(p1);
  }
  const iter = clampNum(r.iteraciones, 100, 10000);
  if (iter !== undefined) out.iteraciones = Math.round(iter);
  const evitado = clampNum(r.factorEvitadoPct, 0, 100);
  if (evitado !== undefined) out.factorEvitadoPct = Math.round(evitado);

  if (r.uberOverrides && typeof r.uberOverrides === "object" && !Array.isArray(r.uberOverrides)) {
    const uo: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.uberOverrides as Record<string, unknown>)) {
      const val = clampNum(v, 50, 600);
      if (val !== undefined) uo[k] = Math.round(val);
    }
    out.uberOverrides = uo;
  }

  if (typeof r.compMismas === "boolean") out.compMismas = r.compMismas;
  if (r.compComun) out.compComun = sanitizeCondiciones(r.compComun, cond);
  if (Array.isArray(r.compEscenarios)) {
    const escs: EscenarioComp[] = [];
    for (const item of r.compEscenarios) {
      if (!item || typeof item !== "object") continue;
      const e = item as Record<string, unknown>;
      const eId = Number(e.id);
      const vId = Number(e.vehiculoId);
      if (!Number.isFinite(eId) || !Number.isFinite(vId)) continue;
      let vehEdit: EscenarioComp["vehEdit"];
      if (e.vehEdit && typeof e.vehEdit === "object") {
        const ve = e.vehEdit as Record<string, unknown>;
        const km = clampNum(ve.km_gal_ciudad, 3, 150);
        const comb = isValidFuel(ve.combustible_nombre) ? ve.combustible_nombre : undefined;
        if (km !== undefined || comb !== undefined) {
          vehEdit = {};
          if (km !== undefined) vehEdit.km_gal_ciudad = round2(km);
          if (comb !== undefined) vehEdit.combustible_nombre = comb;
        }
      }
      escs.push({
        id: eId,
        vehiculoId: vId,
        cond: sanitizeCondiciones(e.cond, cond),
        vehEdit,
      });
    }
    out.compEscenarios = escs;
  }

  return out;
}

export function savePersistedAppState(s: PersistedAppState): void {
  writeStorageJson(APP_STATE_KEY, s);
}
