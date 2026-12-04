export type CombustibleNombre = "Gasolina Regular" | "Gasolina Superior" | "Diésel";
export type CategoriaVehiculo = "Compacto" | "Turismo" | "SUV" | "Pick-up" | "Híbrido";

export interface Vehiculo {
  id: number;
  marca: string;
  modelo: string;
  anio: number;
  categoria: CategoriaVehiculo;
  motor_litros: number;
  cilindros: number;
  transmision: string;
  combustible_id: number;
  combustible_nombre: CombustibleNombre;
  km_gal_ciudad: number;
  km_gal_carretera: number;
  km_gal_combinado: number;
  mpg_ciudad: number;
  mpg_carretera: number;
  mpg_combinado: number;
  co2_g_por_km: number;
  fuente: string;
  epa_vehicle_id: number | null;
  esPersonalizado?: boolean;
}

export interface CombustibleRef {
  id: number;
  nombre: CombustibleNombre;
  precioSenDefault: number;
  variacionSemanalStdL: number;
  factorCo2KgPorGalon: number;
}

export const COMBUSTIBLES_SEN_2026: Record<CombustibleNombre, CombustibleRef> = {
  "Gasolina Regular": {
    id: 1,
    nombre: "Gasolina Regular",
    precioSenDefault: 97.85,
    variacionSemanalStdL: 1.85,
    factorCo2KgPorGalon: 8.89,
  },
  "Gasolina Superior": {
    id: 2,
    nombre: "Gasolina Superior",
    precioSenDefault: 106.4,
    variacionSemanalStdL: 2.05,
    factorCo2KgPorGalon: 8.89,
  },
  "Diésel": {
    id: 3,
    nombre: "Diésel",
    precioSenDefault: 91.2,
    variacionSemanalStdL: 1.75,
    factorCo2KgPorGalon: 10.18,
  },
};

export interface FranjaHorariaConfig {
  id: string;
  nombre: string;
  corto: string;
  min: number;
  moda: number;
  max: number;
  recargoUberPct: number;
  etiquetaTrafico: string;
}

export const FRANJAS_HORARIAS: FranjaHorariaConfig[] = [
  {
    id: "pico_am",
    nombre: "Hora pico AM (6:30 – 8:30)",
    corto: "Pico AM",
    min: 1.18,
    moda: 1.26,
    max: 1.38,
    recargoUberPct: 0.12,
    etiquetaTrafico: "Hora pico · Tráfico +26%",
  },
  {
    id: "moderado",
    nombre: "Mediodía / Moderado (12:00 – 13:30)",
    corto: "Mediodía",
    min: 1.06,
    moda: 1.14,
    max: 1.22,
    recargoUberPct: 0.04,
    etiquetaTrafico: "Tráfico moderado +14%",
  },
  {
    id: "pico_pm",
    nombre: "Hora pico PM (17:00 – 19:30)",
    corto: "Pico PM",
    min: 1.2,
    moda: 1.3,
    max: 1.42,
    recargoUberPct: 0.18,
    etiquetaTrafico: "Hora pico crítica +30%",
  },
  {
    id: "nocturno",
    nombre: "Nocturno (20:00 – 22:30)",
    corto: "Nocturno",
    min: 1.0,
    moda: 1.04,
    max: 1.1,
    recargoUberPct: 0.22,
    etiquetaTrafico: "Fluido · Tarifa nocturna +22%",
  },
];

export interface SimulationInput {
  vehiculo: Vehiculo;
  precioCombustibleL: number;
  distanciaKmIda: number;
  idaYVuelta: boolean;
  cuotaPasajeroL: number;
  horizonteDias: number;
  franjaId: string;
  /** Franja del viaje de vuelta (solo con idaYVuelta). Si se omite, se usa franjaId. */
  franjaVueltaId?: string;
  /** Cuota del viaje de vuelta (solo con idaYVuelta). Si se omite, se usa cuotaPasajeroL. */
  cuotaVueltaL?: number;
  uberMediaL: number;
  iteraciones?: number;
  prob0?: number;
  prob1?: number;
  /** Fraccion del consumo de un viaje individual que se evita por cada pasajero (default 0.58). */
  factorViajeEvitado?: number;
}

/** Desviacion estandar (L) de la tarifa Taxi/Uber alrededor de su media. */
export const UBER_SIGMA_L = 14;
/** Truncamiento de la tarifa Taxi/Uber: +-40% de la media (~5 sigma en las rutas base). */
export const UBER_TRUNC_PCT = 0.4;
/** Tope del ajuste semanal del precio del combustible respecto al precio inicial. */
export const TOPE_VARIACION_PRECIO_PCT = 0.12;
export const FACTOR_VIAJE_EVITADO_DEFAULT = 0.58;

export interface SimulationResult {
  iteraciones: number;
  recuperacionPct: number;
  ingresoCuotasL: number;
  gastoSoloConductorL: number;
  gastoNetoConductorL: number;
  galonesSoloTotal: number;
  galonesCompartidoTotal: number;
  galonesAhorrados: number;
  ahorroPasajeroL: number;
  gastoPasajeroUberL: number;
  gastoPasajeroEcoFuelL: number;
  ahorroPasajeroPct: number;
  co2EvitadoKg: number;
  factorCo2Epa: number;
  p10Pct: number;
  p50Pct: number;
  p90Pct: number;
  histogramBins: Array<{ label: string; count: number; pctHeight: number; inCore: boolean }>;
  /** % de recuperacion de cada corrida, en el orden en que se ejecutaron (para la animacion). */
  recuperacionesPorCorrida: number[];
  kmGalEfectivo: number;
  costoPorKmEfectivo: number;
  estadoViabilidad: "optimo" | "viable" | "bajo";
}

// PRNG deterministico rapido (Mulberry32) para que al ajustar sliders las barras respondan con estabilidad
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleTriangular(rng: () => number, min: number, mode: number, max: number): number {
  const u = rng();
  const f = (mode - min) / (max - min);
  if (u < f) {
    return min + Math.sqrt(u * (max - min) * (mode - min));
  }
  return max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

function sampleNormal(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function runMonteCarlo(input: SimulationInput): SimulationResult {
  const iteraciones = input.iteraciones ?? 1000;
  const prob0 = input.prob0 ?? 0.15;
  const prob1 = input.prob1 ?? 0.45;
  const factorViajeEvitado = input.factorViajeEvitado ?? FACTOR_VIAJE_EVITADO_DEFAULT;
  const franja = FRANJAS_HORARIAS.find((f) => f.id === input.franjaId) ?? FRANJAS_HORARIAS[0];
  const combRef = COMBUSTIBLES_SEN_2026[input.vehiculo.combustible_nombre];
  const factorCo2Epa = combRef.factorCo2KgPorGalon;

  // Tramos de cada jornada: ida y, opcionalmente, vuelta con su propia franja horaria y cuota.
  const franjaVuelta = FRANJAS_HORARIAS.find((f) => f.id === input.franjaVueltaId) ?? franja;
  const cuotaVuelta = input.cuotaVueltaL ?? input.cuotaPasajeroL;
  const tramos = input.idaYVuelta
    ? [
        { franja, cuota: input.cuotaPasajeroL },
        { franja: franjaVuelta, cuota: cuotaVuelta },
      ]
    : [{ franja, cuota: input.cuotaPasajeroL }];
  const baseKmGal = input.vehiculo.km_gal_ciudad > 0 ? input.vehiculo.km_gal_ciudad : input.vehiculo.km_gal_combinado;
  const seed = Math.round(
    input.vehiculo.id * 97 +
      input.distanciaKmIda * 31 +
      input.cuotaPasajeroL * 13 +
      (input.idaYVuelta ? cuotaVuelta * 3 : 0) +
      input.precioCombustibleL * 7 +
      input.horizonteDias * 5,
  );
  const rng = mulberry32(seed || 2026);

  const recoveries: number[] = [];
  let sumSoloCost = 0;
  let sumIncome = 0;
  let sumGalConductor = 0;
  let sumGalEvitados = 0;
  let sumPasajeroUber = 0;
  let sumPasajeroEco = 0;

  for (let run = 0; run < iteraciones; run++) {
    let runSoloCost = 0;
    let runIncome = 0;
    let runGalCond = 0;
    let runGalSaved = 0;
    let runUber1Pax = 0;
    let runEco1Pax = 0;

    let weeklyFuelPrice = input.precioCombustibleL;

    for (let day = 0; day < input.horizonteDias; day++) {
      // Variacion semanal SEN Honduras (2026) cada 5 jornadas laborales
      if (day > 0 && day % 5 === 0) {
        const delta = sampleNormal(rng) * combRef.variacionSemanalStdL;
        weeklyFuelPrice = Math.max(
          input.precioCombustibleL * (1 - TOPE_VARIACION_PRECIO_PCT),
          Math.min(input.precioCombustibleL * (1 + TOPE_VARIACION_PRECIO_PCT), weeklyFuelPrice + delta),
        );
      }

      // Disponibilidad diaria de pasajeros coincidentes (0, 1 o 2), la misma para ida y vuelta
      const uPax = rng();
      const pax = uPax < prob0 ? 0 : uPax < prob0 + prob1 ? 1 : 2;

      for (const tramo of tramos) {
        // Factor estocastico de congestion vial (distribucion triangular, Law 2015) sobre rendimiento urbano (ciudad)
        const trafficFactor = sampleTriangular(rng, tramo.franja.min, tramo.franja.moda, tramo.franja.max);
        const galonesTramo = (input.distanciaKmIda / baseKmGal) * trafficFactor;

        // Escenario base: consolidar viajes evita desplazamientos individuales equivalentes
        // (fraccion configurable del consumo de un viaje individual por pasajero movilizado)
        const galonesEvitados = pax * galonesTramo * factorViajeEvitado;

        // Tarifa de referencia Taxi/Uber (normal truncada alrededor de uberMediaL + recargo horario)
        const uberMedia = input.uberMediaL * (1 + tramo.franja.recargoUberPct);
        const uberTrip = Math.max(
          uberMedia * (1 - UBER_TRUNC_PCT),
          Math.min(uberMedia * (1 + UBER_TRUNC_PCT), uberMedia + sampleNormal(rng) * UBER_SIGMA_L),
        );

        runSoloCost += galonesTramo * weeklyFuelPrice;
        runIncome += pax * tramo.cuota;
        runGalCond += galonesTramo;
        runGalSaved += galonesEvitados;
        runUber1Pax += uberTrip;
        runEco1Pax += tramo.cuota;
      }
    }

    const recPct = runSoloCost > 0 ? (runIncome / runSoloCost) * 100 : 0;
    recoveries.push(recPct);
    sumSoloCost += runSoloCost;
    sumIncome += runIncome;
    sumGalConductor += runGalCond;
    sumGalEvitados += runGalSaved;
    sumPasajeroUber += runUber1Pax;
    sumPasajeroEco += runEco1Pax;
  }

  const recuperacionesPorCorrida = recoveries.slice();
  recoveries.sort((a, b) => a - b);
  const pctAt = (p: number) => recoveries[Math.min(recoveries.length - 1, Math.floor(p * recoveries.length))];
  const p10Pct = Number(pctAt(0.1).toFixed(1));
  const p50Pct = Number(pctAt(0.5).toFixed(1));
  const p90Pct = Number(pctAt(0.9).toFixed(1));

  const gastoSoloConductorL = Math.round(sumSoloCost / iteraciones);
  const ingresoCuotasL = Math.round(sumIncome / iteraciones);
  const gastoNetoConductorL = Math.max(0, gastoSoloConductorL - ingresoCuotasL);
  const recuperacionPct = gastoSoloConductorL > 0
    ? Number(Math.min(100, (ingresoCuotasL / gastoSoloConductorL) * 100).toFixed(1))
    : 0;

  const galonesCompartidoTotal = Number((sumGalConductor / iteraciones).toFixed(1));
  const galonesAhorrados = Number((sumGalEvitados / iteraciones).toFixed(1));
  const galonesSoloTotal = Number((galonesCompartidoTotal + galonesAhorrados).toFixed(1));

  const gastoPasajeroUberL = Math.round(sumPasajeroUber / iteraciones);
  const gastoPasajeroEcoFuelL = Math.round(sumPasajeroEco / iteraciones);
  const ahorroPasajeroL = Math.max(0, gastoPasajeroUberL - gastoPasajeroEcoFuelL);
  const ahorroPasajeroPct =
    gastoPasajeroUberL > 0 ? Math.round((ahorroPasajeroL / gastoPasajeroUberL) * 100) : 0;

  const co2EvitadoKg = Number((galonesAhorrados * factorCo2Epa).toFixed(1));

  // Histograma de 10 barras centrado entre min y max de las corridas
  const minR = recoveries[0];
  const maxR = Math.max(minR + 5, recoveries[recoveries.length - 1]);
  const binCount = 10;
  const step = (maxR - minR) / binCount;
  const counts = new Array<number>(binCount).fill(0);
  for (const val of recoveries) {
    const idx = Math.min(binCount - 1, Math.floor((val - minR) / step));
    counts[idx] += 1;
  }
  const maxBin = Math.max(1, ...counts);
  const histogramBins = counts.map((count, i) => {
    const start = minR + i * step;
    const mid = start + step / 2;
    return {
      label: `${Math.round(start)}%`,
      count,
      pctHeight: Math.max(8, Math.round((count / maxBin) * 100)),
      inCore: mid >= p10Pct && mid <= p90Pct,
    };
  });

  const baseKmGalRef = input.vehiculo.km_gal_ciudad > 0 ? input.vehiculo.km_gal_ciudad : input.vehiculo.km_gal_combinado;
  const kmGalEfectivo = Number((baseKmGalRef / franja.moda).toFixed(1));
  const costoPorKmEfectivo = Number((input.precioCombustibleL / kmGalEfectivo).toFixed(2));
  const estadoViabilidad =
    recuperacionPct >= 60 && ahorroPasajeroPct >= 50
      ? "optimo"
      : recuperacionPct >= 40
        ? "viable"
        : "bajo";

  return {
    iteraciones,
    recuperacionPct,
    ingresoCuotasL,
    gastoSoloConductorL,
    gastoNetoConductorL,
    galonesSoloTotal,
    galonesCompartidoTotal,
    galonesAhorrados,
    ahorroPasajeroL,
    gastoPasajeroUberL,
    gastoPasajeroEcoFuelL,
    ahorroPasajeroPct,
    co2EvitadoKg,
    factorCo2Epa,
    p10Pct,
    p50Pct,
    p90Pct,
    histogramBins,
    recuperacionesPorCorrida,
    kmGalEfectivo,
    costoPorKmEfectivo,
    estadoViabilidad,
  };
}
