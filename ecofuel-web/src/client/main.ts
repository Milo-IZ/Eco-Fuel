import "./styles.css";
import rawDb from "../data/vehiculos_ecofuel.json";
import { DEPARTAMENTOS_RUTAS, estimarTrayecto } from "../data/rutas.ts";
import {
  COMBUSTIBLES_SEN_2026,
  FRANJAS_HORARIAS,
  runMonteCarlo,
  type CategoriaVehiculo,
  type CombustibleNombre,
  type Vehiculo,
} from "../shared/montecarlo.ts";

const CUSTOM_VEH_KEY = "ecofuel_custom_vehicles_v1";

type ViewId = "simulador" | "catalogo" | "agregar" | "escenarios";

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function loadCustomVehicles(): Vehiculo[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_VEH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Vehiculo[]) : [];
  } catch {
    return [];
  }
}

function saveCustomVehicles(list: Vehiculo[]): void {
  try {
    window.localStorage.setItem(CUSTOM_VEH_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage error
  }
}

const baseVehicles: Vehiculo[] = (rawDb.vehiculos as Vehiculo[]).map((v) => ({ ...v }));
let customVehicles: Vehiculo[] = loadCustomVehicles();

function getAllVehicles(): Vehiculo[] {
  return [...customVehicles, ...baseVehicles];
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

// Estado global de la app de mockups
const state = {
  viewport: "desktop" as "desktop" | "mobile",
  view: "simulador" as ViewId,
  vehiculoId: findDefaultByFuel("Gasolina Regular").id,

  // Selector de trayecto (Tegucigalpa primero, escalable por departamento)
  deptoId: "fm",
  routeMode: "lugares" as "lugares" | "manual",
  origenId: "kennedy",
  destinoId: "unah",
  distanciaManualKm: 8.4,
  idaYVuelta: true,

  // Precios de combustible editables (si subio esta semana)
  preciosCombustible: {
    "Gasolina Regular": COMBUSTIBLES_SEN_2026["Gasolina Regular"].precioSenDefault,
    "Gasolina Superior": COMBUSTIBLES_SEN_2026["Gasolina Superior"].precioSenDefault,
    "Diésel": COMBUSTIBLES_SEN_2026["Diésel"].precioSenDefault,
  } as Record<CombustibleNombre, number>,

  // Parametros de simulacion
  cuotaPasajeroL: 15,
  horizonteDias: 20,
  franjaId: "pico_am",

  // Filtros catalogo
  catSearch: "",
  catFuel: "Todos" as "Todos" | CombustibleNombre,
  catTipo: "Todos" as "Todos" | CategoriaVehiculo,
  catDecada: "Todas" as "Todas" | "2000" | "2010" | "2020",
  catLimit: 24,
};

function getSelectedVehicle(): Vehiculo {
  const all = getAllVehicles();
  return all.find((v) => v.id === state.vehiculoId) ?? all[0];
}

function getCurrentRouteInfo(): { distanciaKm: number; uberMediaL: number; etiqueta: string; deptoNombre: string } {
  const depto = DEPARTAMENTOS_RUTAS.find((d) => d.id === state.deptoId) ?? DEPARTAMENTOS_RUTAS[0];
  if (state.routeMode === "manual" || !depto.disponible || depto.lugares.length === 0) {
    const km = Math.max(1, Number(state.distanciaManualKm) || 8.4);
    const uberMediaL = Math.round(Math.min(260, Math.max(120, 105 + km * 7.8)));
    return {
      distanciaKm: km,
      uberMediaL,
      etiqueta: `Trayecto personalizado (${km} km) · ${depto.ciudadPrincipal}`,
      deptoNombre: depto.nombre,
    };
  }
  const est = estimarTrayecto(depto, state.origenId, state.destinoId);
  return { ...est, deptoNombre: depto.nombre };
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
  const allCount = getAllVehicles().length;
  const countEl = document.getElementById("nav-veh-count");
  if (countEl) countEl.textContent = String(allCount);

  document.querySelectorAll<HTMLButtonElement>(".nav-tab, .mob-tab").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.view === state.view);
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

  if (state.viewport === "mobile") {
    ticker.innerHTML = `<span class="sen-dot"></span><span>${anyCustom ? "Ajustado" : "SEN"} L ${activePrice}/gal</span>`;
  } else {
    ticker.innerHTML = `<span class="sen-dot"></span><span class="sen-ticker-full">${anyCustom ? "Precios ajustados" : "SEN Honduras 2026"} · Reg. L ${pReg} · Sup. L ${pSup} · Diésel L ${pDie}/gal</span>`;
  }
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

  const sim = runMonteCarlo({
    vehiculo: veh,
    precioCombustibleL: precioActual,
    distanciaKmIda: route.distanciaKm,
    idaYVuelta: state.idaYVuelta,
    cuotaPasajeroL: state.cuotaPasajeroL,
    horizonteDias: state.horizonteDias,
    franjaId: state.franjaId,
    uberMediaL: route.uberMediaL,
    iteraciones: 1000,
  });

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
        : "Cuota baja · Ajustar";

  const sharedCostPct = sim.gastoSoloConductorL > 0
    ? Math.max(8, Math.round((sim.gastoNetoConductorL / sim.gastoSoloConductorL) * 100))
    : 30;
  const pasEcoPct = sim.gastoPasajeroUberL > 0
    ? Math.max(8, Math.round((sim.gastoPasajeroEcoFuelL / sim.gastoPasajeroUberL) * 100))
    : 32;
  const galCompPct = sim.galonesSoloTotal > 0
    ? Math.max(12, Math.round((sim.galonesCompartidoTotal / sim.galonesSoloTotal) * 100))
    : 56;

  root.innerHTML = `
    <div class="sim-split">
      <!-- RAIL IZQUIERDO: CONFIGURACIÓN -->
      <aside class="panel">
        <h2 class="panel-title">Parámetros del trayecto</h2>
        <p class="panel-sub">Elige tu vehículo, trayecto en Tegucigalpa y precio actual del combustible.</p>

        <!-- Vehículo seleccionado -->
        <div class="selected-veh-card ${vehToneClass}">
          <div class="sv-top">
            <div>
              <div class="sv-name">${esc(veh.marca)} ${esc(veh.modelo)} (${veh.anio})</div>
              <div class="sv-specs">
                ${esc(veh.categoria)} · ${veh.motor_litros}L · ${esc(veh.combustible_nombre)} · ${veh.km_gal_combinado} km/gal
              </div>
            </div>
            <div class="sv-links">
              <button type="button" class="text-link" id="go-catalog">Cambiar</button>
              <button type="button" class="text-link" id="go-add-veh">+ Nuevo</button>
            </div>
          </div>
        </div>

        <!-- Selector de trayecto por Departamento y Lugares de Tegucigalpa -->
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
                <div class="quick-routes">
                  ${depto.rutasRapidas
                    .map(
                      (r) =>
                        `<button type="button" class="quick-chip ${r.origenId === state.origenId && r.destinoId === state.destinoId ? "is-active" : ""}" data-qroute="${r.id}">${esc(r.etiqueta)} (${r.distanciaKm} km)</button>`,
                    )
                    .join("")}
                </div>
                <p class="field-hint">
                  Distancia estimada: <strong>${route.distanciaKm} km</strong> solo ida (${state.idaYVuelta ? `${(route.distanciaKm * 2).toFixed(1)} km ida y vuelta` : "solo ida"}) · Ref. Taxi/Uber: L ${route.uberMediaL}
                </p>
              `
              : `
                <div>
                  <label class="field-label" for="inp-dist-manual">Distancia del trayecto solo ida (km)</label>
                  <input id="inp-dist-manual" type="number" step="0.5" min="1" max="80" class="input-ctrl" value="${state.distanciaManualKm}" />
                  <p class="field-hint">Útil para zonas o municipios aún no listados.</p>
                </div>
              `
          }
        </div>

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
          <p class="field-hint">¿Subió o bajó el combustible esta semana? Modifica el valor para mayor precisión.</p>
        </div>

        <!-- Cuota y Horizonte -->
        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="inp-cuota">Cuota pasajero (L/viaje)</label>
            <input id="inp-cuota" type="number" step="5" min="15" max="150" class="input-ctrl" value="${state.cuotaPasajeroL}" />
          </div>
          <div>
            <label class="field-label" for="inp-dias">Días a simular</label>
            <input id="inp-dias" type="number" step="1" min="5" max="60" class="input-ctrl" value="${state.horizonteDias}" />
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
            <input id="chk-roundtrip" type="checkbox" ${state.idaYVuelta ? "checked" : ""} />
            <span>Incluir viaje de ida y vuelta cada jornada</span>
          </label>
        </div>

        <!-- Franja horaria -->
        <div class="field-group">
          <span class="field-label">Franja horaria habitual</span>
          <div class="chip-grid">
            ${FRANJAS_HORARIAS.map(
              (f) =>
                `<button type="button" class="horario-chip ${f.id === state.franjaId ? "is-active" : ""}" data-franja="${f.id}">${esc(f.corto)}</button>`,
            ).join("")}
          </div>
          <p class="field-hint">${esc(franja.nombre)} · Rendimiento efectivo estimado: <strong>${sim.kmGalEfectivo} km/gal</strong> (L ${sim.costoPorKmEfectivo}/km)</p>
        </div>

        <button type="button" class="btn btn-primary btn-full" id="btn-rerun">
          Recalcular simulación Monte Carlo (1,000 corridas)
        </button>
      </aside>

      <!-- ÁREA DERECHA: RESULTADOS -->
      <section class="results-stack">
        <!-- Hero compacto para Vista Móvil -->
        <div class="mobile-hero-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem">
            <span style="font-size:0.75rem;color:#D9F99D;font-weight:600">Recuperación estimada</span>
            <span class="badge badge-lime">${esc(viabText)}</span>
          </div>
          <div class="kpi-val">${sim.recuperacionPct}%</div>
          <p>
            Recuperas <strong>L ${sim.ingresoCuotasL.toLocaleString("es-HN")}</strong> en ${state.horizonteDias} días.
            Tu gasto neto baja de L ${sim.gastoSoloConductorL.toLocaleString("es-HN")} a L ${sim.gastoNetoConductorL.toLocaleString("es-HN")}.
          </p>
        </div>

        <div class="res-header">
          <div>
            <h1 class="res-title">${esc(route.etiqueta)}</h1>
            <p class="res-sub">
              Promedio tras ${sim.iteraciones.toLocaleString("es-HN")} corridas Monte Carlo (${state.horizonteDias} jornadas · ${esc(veh.marca)} ${esc(veh.modelo)} ${veh.anio} · L ${precioActual.toFixed(2)}/gal)
            </p>
          </div>
          <div class="res-badges">
            <span class="badge ${fuelBadgeClass(veh.combustible_nombre)}">${esc(veh.combustible_nombre)}</span>
            <span class="badge badge-lime">${esc(viabText)}</span>
            <span class="badge badge-amber">${esc(franja.etiquetaTrafico)}</span>
          </div>
        </div>

        <!-- 4 KPI Cards -->
        <div class="kpi-grid">
          <article class="kpi-card">
            <span class="kpi-lbl">Recuperación del conductor</span>
            <strong class="kpi-val">${sim.recuperacionPct}%</strong>
            <span class="kpi-delta">+L ${sim.ingresoCuotasL.toLocaleString("es-HN")} recibidos</span>
            <span class="kpi-sub">Gasto baja de L ${sim.gastoSoloConductorL.toLocaleString("es-HN")} a L ${sim.gastoNetoConductorL.toLocaleString("es-HN")}</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-lbl">Combustible ahorrado</span>
            <strong class="kpi-val">${sim.galonesAhorrados} gal</strong>
            <span class="kpi-delta">-${Math.round((sim.galonesAhorrados / Math.max(1, sim.galonesSoloTotal)) * 100)}% consumo</span>
            <span class="kpi-sub">Al consolidar viajes individuales</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-lbl">Ahorro neto por pasajero</span>
            <strong class="kpi-val">L ${sim.ahorroPasajeroL.toLocaleString("es-HN")}</strong>
            <span class="kpi-delta">-${sim.ahorroPasajeroPct}% vs. Taxi / Uber</span>
            <span class="kpi-sub">Cuota L ${state.cuotaPasajeroL} vs. media L ${Math.round(route.uberMediaL * (1 + franja.recargoUberPct))}</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-lbl">Reducción de CO₂</span>
            <strong class="kpi-val">${sim.co2EvitadoKg} kg</strong>
            <span class="kpi-delta">Factor EPA 2024</span>
            <span class="kpi-sub">${sim.factorCo2Epa} kg CO₂/gal (${esc(veh.combustible_nombre)})</span>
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

            <div class="bar-group">
              <div class="bar-head">
                <strong>Gasto del conductor (${state.horizonteDias} días)</strong>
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
                <strong>Gasto por pasajero (${state.horizonteDias} días)</strong>
                <span class="bar-save">Ahorra L ${sim.ahorroPasajeroL.toLocaleString("es-HN")} (-${sim.ahorroPasajeroPct}%)</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-solo" style="width:100%"></div></div>
                <span class="bar-val">L ${sim.gastoPasajeroUberL.toLocaleString("es-HN")} Uber</span>
              </div>
              <div class="bar-row">
                <div class="bar-track"><div class="bar-fill is-shared" style="width:${pasEcoPct}%"></div></div>
                <span class="bar-val">L ${sim.gastoPasajeroEcoFuelL.toLocaleString("es-HN")} EcoFuel</span>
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
            <h3 class="panel-title">Distribución Monte Carlo (1,000 corridas)</h3>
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
                <span>P10 Conservador</span>
                <strong>${sim.p10Pct}%</strong>
              </div>
              <div class="pct-box is-median">
                <span>P50 Mediana</span>
                <strong>${sim.p50Pct}%</strong>
              </div>
              <div class="pct-box">
                <span>P90 Óptimo</span>
                <strong>${sim.p90Pct}%</strong>
              </div>
            </div>
          </div>
        </div>

        <!-- Aviso normativo -->
        <div class="legal-strip">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="flex-shrink:0">
            <path d="M12 3L4 6.5V12C4 16.8 7.4 20.9 12 22C16.6 20.9 20 16.8 20 12V6.5L12 3Z" stroke="#0D6E4F" stroke-width="1.8" stroke-linejoin="round" />
            <path d="M9 12L11 14L15.5 9.5" stroke="#0D6E4F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>
            <strong>Alcance normativo:</strong> Simulador de carpooling privado de gastos compartidos sin fines comerciales,
            diferenciado del transporte público remunerado (Ley de Transporte Terrestre de Honduras, Decreto 155-2015).
            Factores de emisión: EPA (2024).
          </span>
        </div>
      </section>
    </div>
  `;

  // Event listeners del Simulador
  document.getElementById("go-catalog")?.addEventListener("click", () => navigate("catalogo"));
  document.getElementById("go-add-veh")?.addEventListener("click", () => navigate("agregar"));

  root.querySelectorAll<HTMLButtonElement>("[data-rmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.routeMode = btn.dataset.rmode as "lugares" | "manual";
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
    render();
  });

  document.getElementById("sel-origen")?.addEventListener("change", (ev) => {
    state.origenId = (ev.target as HTMLSelectElement).value;
    render();
  });
  document.getElementById("sel-destino")?.addEventListener("change", (ev) => {
    state.destinoId = (ev.target as HTMLSelectElement).value;
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-qroute]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = depto.rutasRapidas.find((x) => x.id === btn.dataset.qroute);
      if (r) {
        state.origenId = r.origenId;
        state.destinoId = r.destinoId;
        render();
      }
    });
  });

  document.getElementById("inp-dist-manual")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (val >= 1 && val <= 80) {
      state.distanciaManualKm = val;
      render();
    }
  });

  document.getElementById("inp-fuel-price")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (val >= 50 && val <= 200) {
      state.preciosCombustible[veh.combustible_nombre] = val;
      showToast(`Precio de ${veh.combustible_nombre} actualizado a L ${val.toFixed(2)}/gal`);
      render();
    }
  });

  document.getElementById("btn-reset-sen")?.addEventListener("click", () => {
    state.preciosCombustible[veh.combustible_nombre] = precioSenBase;
    showToast(`Precio SEN restablecido (L ${precioSenBase.toFixed(2)}/gal)`);
    render();
  });

  document.getElementById("inp-cuota")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (val >= 15 && val <= 150) {
      state.cuotaPasajeroL = val;
      render();
    }
  });

  document.getElementById("inp-dias")?.addEventListener("change", (ev) => {
    const val = Number((ev.target as HTMLInputElement).value);
    if (val >= 5 && val <= 60) {
      state.horizonteDias = val;
      render();
    }
  });

  document.getElementById("chk-roundtrip")?.addEventListener("change", (ev) => {
    state.idaYVuelta = (ev.target as HTMLInputElement).checked;
    render();
  });

  root.querySelectorAll<HTMLButtonElement>("[data-franja]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.franjaId = btn.dataset.franja!;
      render();
    });
  });

  document.getElementById("btn-rerun")?.addEventListener("click", () => {
    showToast("Simulación Monte Carlo (1,000 corridas) actualizada");
    render();
  });
}

// ============================================================================
// VISTA 2: CATÁLOGO DE VEHÍCULOS (334 MODELOS 2000–2026)
// ============================================================================
function renderCatalogo(root: HTMLElement): void {
  const all = getAllVehicles();
  const q = state.catSearch.trim().toLowerCase();
  const filtered = all.filter((v) => {
    if (state.catFuel !== "Todos" && v.combustible_nombre !== state.catFuel) return false;
    if (state.catTipo !== "Todos" && v.categoria !== state.catTipo) return false;
    if (state.catDecada !== "Todas") {
      const dec = Math.floor(v.anio / 10) * 10;
      if (String(dec) !== state.catDecada) return false;
    }
    if (q) {
      const hay = `${v.marca} ${v.modelo} ${v.anio} ${v.categoria} ${v.combustible_nombre}`.toLowerCase();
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
          ${filtered.length} de ${all.length} vehículos disponibles · Datos oficiales EPA FuelEconomy.gov + modelos de Honduras.
        </p>
      </div>
      <button type="button" class="btn btn-primary" id="btn-cat-add">+ Agregar vehículo personalizado</button>
    </div>

    <div class="filter-toolbar">
      <div class="search-wrap">
        <input id="cat-search" type="search" class="input-ctrl" placeholder="Buscar marca, modelo o año (ej. Corolla 2012, Hilux, Civic)..." value="${esc(state.catSearch)}" />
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
          ["2020", "2020–2026"],
        ] as const)
          .map(
            ([val, lbl]) =>
              `<button type="button" class="pill-btn ${state.catDecada === val ? "is-active" : ""}" data-cdec="${val}">${lbl}</button>`,
          )
          .join("")}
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
                const precio = state.preciosCombustible[v.combustible_nombre];
                const costoKm = (precio / v.km_gal_combinado).toFixed(2);
                const epa = COMBUSTIBLES_SEN_2026[v.combustible_nombre].factorCo2KgPorGalon;
                return `
                  <article class="veh-card ${isSel ? "is-selected" : ""}">
                    <div class="veh-card-top">
                      <div>
                        <h3>${esc(v.marca)} ${esc(v.modelo)} (${v.anio})</h3>
                        <div class="veh-card-meta">
                          ${esc(v.categoria)} · ${v.motor_litros}L · ${v.cilindros} cil.${v.esPersonalizado ? " · Personalizado" : ""}
                        </div>
                      </div>
                      <span class="badge ${fuelBadgeClass(v.combustible_nombre)}">${esc(v.combustible_nombre.replace("Gasolina ", ""))}</span>
                    </div>
                    <div class="veh-metrics">
                      <div><span>Combinado</span><strong>${v.km_gal_combinado} km/gal</strong></div>
                      <div><span>Costo est.</span><strong>L ${costoKm}/km</strong></div>
                      <div><span>Factor EPA</span><strong>${epa} kg/gal</strong></div>
                    </div>
                    <button type="button" class="btn ${isSel ? "btn-primary" : "btn-secondary"} btn-full" data-pick-veh="${v.id}">
                      ${isSel ? "Seleccionado en simulador" : "Usar en simulador"}
                    </button>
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
    state.catSearch = searchInp.value;
    state.catLimit = 24;
    render();
    const nextInp = document.getElementById("cat-search") as HTMLInputElement | null;
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
    }
  });

  document.getElementById("btn-cat-add")?.addEventListener("click", () => navigate("agregar"));
  document.getElementById("btn-empty-add")?.addEventListener("click", () => navigate("agregar"));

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
      const picked = getSelectedVehicle();
      showToast(`Vehículo activo: ${picked.marca} ${picked.modelo} ${picked.anio}`);
      navigate("simulador");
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
          Si tu automóvil no aparece en la base de datos de 334 modelos, ingresa sus datos para simular con precisión.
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
            <label class="field-label" for="av-anio">Año (2000 – 2026) *</label>
            <input id="av-anio" type="number" min="2000" max="2026" class="input-ctrl" value="2018" required />
          </div>
          <div>
            <label class="field-label" for="av-cat">Categoría *</label>
            <select id="av-cat" class="select-ctrl">
              <option value="Turismo">Turismo</option>
              <option value="Compacto">Compacto</option>
              <option value="SUV">SUV</option>
              <option value="Pick-up">Pick-up</option>
              <option value="Híbrido">Híbrido</option>
            </select>
          </div>
        </div>

        <div class="two-col-inputs field-group">
          <div>
            <label class="field-label" for="av-motor">Motor / Cilindraje (Litros) *</label>
            <input id="av-motor" type="number" step="0.1" min="0.8" max="6.5" class="input-ctrl" value="1.6" required />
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
            <input id="av-rend" type="number" step="0.5" min="4" max="120" class="input-ctrl" value="44" required />
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-full">Guardar vehículo y usar en simulador</button>
      </form>

      <!-- Vista previa en vivo del vehículo a agregar -->
      <aside class="panel">
        <h2 class="panel-title">Vista previa del cálculo</h2>
        <p class="panel-sub">Así se integrará tu vehículo al motor Monte Carlo y a la base de datos SQLite.</p>

        <div id="av-preview" class="selected-veh-card" style="margin-top:0.5rem"></div>

        ${
          customVehicles.length > 0
            ? `
              <div style="margin-top:1.1rem">
                <h3 class="panel-title" style="font-size:0.95rem">Tus vehículos personalizados (${customVehicles.length})</h3>
                <div style="display:flex;flex-direction:column;gap:0.5rem;margin-top:0.5rem">
                  ${customVehicles
                    .map(
                      (cv) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding:0.55rem 0.75rem;border:1px solid var(--border-default);border-radius:8px;font-size:0.82rem">
                        <span><strong>${esc(cv.marca)} ${esc(cv.modelo)}</strong> (${cv.anio}) · ${cv.km_gal_combinado} km/gal</span>
                        <button type="button" class="text-link" data-use-custom="${cv.id}">Usar</button>
                      </div>`,
                    )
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

  const computeKmGal = (): { kmGal: number; fuel: CombustibleNombre; marca: string; modelo: string; anio: number; motor: number; cat: CategoriaVehiculo } => {
    const marca = (document.getElementById("av-marca") as HTMLInputElement).value.trim() || "Mi Vehículo";
    const modelo = (document.getElementById("av-modelo") as HTMLInputElement).value.trim() || "Personalizado";
    const anio = Number((document.getElementById("av-anio") as HTMLInputElement).value) || 2018;
    const motor = Number((document.getElementById("av-motor") as HTMLInputElement).value) || 1.6;
    const cat = (document.getElementById("av-cat") as HTMLSelectElement).value as CategoriaVehiculo;
    const fuel = (document.getElementById("av-fuel") as HTMLSelectElement).value as CombustibleNombre;
    const unit = (document.getElementById("av-unit") as HTMLSelectElement).value;
    const rawVal = Math.max(1, Number((document.getElementById("av-rend") as HTMLInputElement).value) || 40);

    let kmGal = rawVal;
    if (unit === "mpg") kmGal = rawVal * 1.60934;
    else if (unit === "l100") kmGal = 378.541 / rawVal;
    return { kmGal: Number(kmGal.toFixed(1)), fuel, marca, modelo, anio, motor, cat };
  };

  const updatePreview = () => {
    const p = computeKmGal();
    const precio = state.preciosCombustible[p.fuel];
    const costoKm = (precio / Math.max(1, p.kmGal)).toFixed(2);
    const epa = COMBUSTIBLES_SEN_2026[p.fuel].factorCo2KgPorGalon;
    const box = document.getElementById("av-preview")!;
    box.className = `selected-veh-card ${
      p.fuel === "Gasolina Superior" ? "is-superior" : p.fuel === "Diésel" ? "is-diesel" : ""
    }`;
    box.innerHTML = `
      <div class="sv-name">${esc(p.marca)} ${esc(p.modelo)} (${p.anio})</div>
      <div class="sv-specs">${esc(p.cat)} · Motor ${p.motor}L · ${esc(p.fuel)}</div>
      <div class="veh-metrics" style="margin-top:0.65rem">
        <div><span>Rendimiento</span><strong>${p.kmGal} km/gal</strong></div>
        <div><span>Costo base</span><strong>L ${costoKm}/km</strong></div>
        <div><span>Factor EPA</span><strong>${epa} kg/gal</strong></div>
      </div>
    `;
  };

  updatePreview();
  document.getElementById("add-veh-form")!.addEventListener("input", updatePreview);
  document.getElementById("add-veh-form")!.addEventListener("change", updatePreview);

  document.getElementById("add-veh-form")!.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const p = computeKmGal();
    const combRef = COMBUSTIBLES_SEN_2026[p.fuel];
    const newVeh: Vehiculo = {
      id: Date.now(),
      marca: p.marca,
      modelo: p.modelo,
      anio: p.anio,
      categoria: p.cat,
      motor_litros: p.motor,
      cilindros: p.motor >= 3.0 ? 6 : 4,
      transmision: "Automática",
      combustible_id: combRef.id,
      combustible_nombre: p.fuel,
      km_gal_ciudad: Number((p.kmGal * 0.88).toFixed(1)),
      km_gal_carretera: Number((p.kmGal * 1.15).toFixed(1)),
      km_gal_combinado: p.kmGal,
      mpg_ciudad: Number(((p.kmGal * 0.88) / 1.60934).toFixed(1)),
      mpg_carretera: Number(((p.kmGal * 1.15) / 1.60934).toFixed(1)),
      mpg_combinado: Number((p.kmGal / 1.60934).toFixed(1)),
      co2_g_por_km: Number(((combRef.factorCo2KgPorGalon * 1000) / Math.max(1, p.kmGal)).toFixed(1)),
      fuente: "Ingresado por usuario",
      epa_vehicle_id: null,
      esPersonalizado: true,
    };
    customVehicles = [newVeh, ...customVehicles];
    saveCustomVehicles(customVehicles);
    state.vehiculoId = newVeh.id;
    showToast(`Vehículo ${newVeh.marca} ${newVeh.modelo} agregado y seleccionado`);
    navigate("simulador");
  });

  root.querySelectorAll<HTMLButtonElement>("[data-use-custom]").forEach((b) => {
    b.addEventListener("click", () => {
      state.vehiculoId = Number(b.dataset.useCustom);
      navigate("simulador");
    });
  });
}

// ============================================================================
// VISTA 4: ESCENARIOS Y VARIABLES ESTOCÁSTICAS (LAW, 2015)
// ============================================================================
function renderEscenarios(root: HTMLElement): void {
  const curVeh = getSelectedVehicle();
  const curRoute = getCurrentRouteInfo();
  const regVeh = findDefaultByFuel("Gasolina Regular");
  const supVeh = findDefaultByFuel("Gasolina Superior");
  const dieVeh = findDefaultByFuel("Diésel");

  const scenarios = [
    {
      id: "actual",
      nombre: `Actual · ${curRoute.etiqueta}`,
      veh: curVeh,
      dist: curRoute.distanciaKm,
      uber: curRoute.uberMediaL,
      cuota: state.cuotaPasajeroL,
      franja: state.franjaId,
      isCurrent: true,
    },
    {
      id: "reg_eco",
      nombre: "Gasolina Regular · Col. Kennedy → UNAH",
      veh: regVeh,
      dist: 8.4,
      uber: 170,
      cuota: 25,
      franja: "moderado",
      isCurrent: false,
    },
    {
      id: "sup_pico",
      nombre: "Gasolina Superior · Res. Honduras → Morazán",
      veh: supVeh,
      dist: 11.2,
      uber: 185,
      cuota: 35,
      franja: "pico_pm",
      isCurrent: false,
    },
    {
      id: "die_largo",
      nombre: "Diésel Pick-up · El Hatillo → Metrópolis",
      veh: dieVeh,
      dist: 12.8,
      uber: 195,
      cuota: 40,
      franja: "pico_am",
      isCurrent: false,
    },
  ];

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="res-title">Escenarios y variables estocásticas</h1>
        <p class="res-sub">
          Distribuciones de probabilidad del modelo Monte Carlo (Law, 2015) y comparación directa entre combustibles.
        </p>
      </div>
      <button type="button" class="btn btn-primary" id="btn-back-sim">Ajustar en simulador</button>
    </div>

    <div class="stoch-grid">
      <article class="stoch-card">
        <span class="badge badge-emerald" style="align-self:flex-start">Distribución discreta</span>
        <h3>Disponibilidad de pasajeros</h3>
        <div class="stoch-param">0 pas. (15%) · 1 pas. (45%) · 2 pas. (40%)</div>
        <p class="stoch-desc">Modela cuántos pasajeros de la misma zona coinciden diariamente en el trayecto.</p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-amber" style="align-self:flex-start">Distribución triangular</span>
        <h3>Congestión vial por horario</h3>
        <div class="stoch-param">Fluido 1.00× · Moderado 1.14× · Pico 1.38×</div>
        <p class="stoch-desc">Penaliza el rendimiento nominal km/gal según tráfico de Tegucigalpa.</p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-slate" style="align-self:flex-start">Normal truncada</span>
        <h3>Tarifa referencia Taxi / Uber</h3>
        <div class="stoch-param">Base L 150 – L 190 (+22% nocturno)</div>
        <p class="stoch-desc">Referencia real para estimar el ahorro neto mensual de cada pasajero.</p>
      </article>
      <article class="stoch-card">
        <span class="badge badge-emerald" style="align-self:flex-start">Serie SEN Honduras 2026</span>
        <h3>Variación semanal combustible</h3>
        <div class="stoch-param">Ajuste semanal ±L 1.85 / galón</div>
        <p class="stoch-desc">Simula la volatilidad semanal de Gasolina Regular, Superior y Diésel.</p>
      </article>
    </div>

    <div class="panel">
      <h2 class="panel-title">Matriz comparativa (20 jornadas · 1,000 corridas Monte Carlo)</h2>
      <p class="panel-sub">Haz clic en «Cargar» en cualquier fila para probar ese combustible y escenario en el simulador.</p>
      <div class="table-scroll">
        <table class="scen-table">
          <thead>
            <tr>
              <th>Escenario y trayecto</th>
              <th>Vehículo y combustible</th>
              <th>Cuota</th>
              <th>Recuperación</th>
              <th>Ahorro pasajero</th>
              <th>CO₂ evitado (EPA)</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${scenarios
              .map((sc) => {
                const p = state.preciosCombustible[sc.veh.combustible_nombre];
                const r = runMonteCarlo({
                  vehiculo: sc.veh,
                  precioCombustibleL: p,
                  distanciaKmIda: sc.dist,
                  idaYVuelta: true,
                  cuotaPasajeroL: sc.cuota,
                  horizonteDias: 20,
                  franjaId: sc.franja,
                  uberMediaL: sc.uber,
                });
                return `
                  <tr class="${sc.isCurrent ? "is-current" : ""}">
                    <td><strong>${esc(sc.nombre)}</strong><br/><span style="color:var(--ink-muted);font-size:0.75rem">${sc.dist} km solo ida</span></td>
                    <td>${esc(sc.veh.marca)} ${esc(sc.veh.modelo)} (${sc.veh.anio})<br/><span class="badge ${fuelBadgeClass(sc.veh.combustible_nombre)}">${esc(sc.veh.combustible_nombre)}</span></td>
                    <td><strong>L ${sc.cuota}</strong></td>
                    <td><strong style="color:var(--brand-forest)">${r.recuperacionPct}%</strong> (+L ${r.ingresoCuotasL.toLocaleString("es-HN")})</td>
                    <td>L ${r.ahorroPasajeroL.toLocaleString("es-HN")} (-${r.ahorroPasajeroPct}%)</td>
                    <td><strong>${r.co2EvitadoKg} kg</strong><br/><span style="color:var(--ink-muted);font-size:0.74rem">${r.factorCo2Epa} kg/gal</span></td>
                    <td>
                      ${
                        sc.isCurrent
                          ? `<span class="badge badge-lime">Activo</span>`
                          : `<button type="button" class="btn btn-secondary" style="padding:0.35rem 0.7rem;font-size:0.76rem" data-load-scen="${sc.id}">Cargar</button>`
                      }
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById("btn-back-sim")?.addEventListener("click", () => navigate("simulador"));
  root.querySelectorAll<HTMLButtonElement>("[data-load-scen]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sc = scenarios.find((x) => x.id === btn.dataset.loadScen);
      if (!sc) return;
      state.vehiculoId = sc.veh.id;
      state.cuotaPasajeroL = sc.cuota;
      state.franjaId = sc.franja;
      state.deptoId = "fm";
      state.routeMode = "lugares";
      if (sc.id === "reg_eco") {
        state.origenId = "kennedy";
        state.destinoId = "unah";
      } else if (sc.id === "sup_pico") {
        state.origenId = "res_honduras";
        state.destinoId = "morazan";
      } else if (sc.id === "die_largo") {
        state.origenId = "hatillo";
        state.destinoId = "metropolis";
      }
      showToast(`Escenario cargado: ${sc.veh.combustible_nombre}`);
      navigate("simulador");
    });
  });
}

// ============================================================================
// ROUTER & SHELL CONTROLS
// ============================================================================
function navigate(view: ViewId): void {
  state.view = view;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function render(): void {
  updateHeaderAndNav();
  const root = document.getElementById("app-root")!;
  if (state.view === "simulador") renderSimulador(root);
  else if (state.view === "catalogo") renderCatalogo(root);
  else if (state.view === "agregar") renderAgregarVehiculo(root);
  else renderEscenarios(root);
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
  document.getElementById("brand-home")?.addEventListener("click", () => navigate("simulador"));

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
      showToast(`Ejemplo cargado: ${v.marca} ${v.modelo} (${fuel})`);
      navigate("simulador");
    });
  });

  // Deep-link query params (?view=catalogo&fuel=diesel&vp=mobile&hidebar=1&scroll=results)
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
  if (qView && ["simulador", "catalogo", "agregar", "escenarios"].includes(qView)) {
    state.view = qView;
  }

  if (params.get("focus") === "results") {
    document.body.classList.add("is-results-only");
  }

  render();
}

init();
