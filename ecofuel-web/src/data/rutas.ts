export interface LugarInteres {
  id: string;
  nombre: string;
  zona: string;
  lat: number;
  lng: number;
}

export interface RutaRapida {
  id: string;
  origenId: string;
  destinoId: string;
  etiqueta: string;
  distanciaKm: number;
  uberMediaL: number;
}

export interface DepartamentoConfig {
  id: string;
  nombre: string;
  ciudadPrincipal: string;
  disponible: boolean;
  etiquetaEstado: string;
  lugares: LugarInteres[];
  rutasRapidas: RutaRapida[];
}

export const DEPARTAMENTOS_RUTAS: DepartamentoConfig[] = [
  {
    id: "fm",
    nombre: "Francisco Morazán",
    ciudadPrincipal: "Tegucigalpa, M.D.C.",
    disponible: true,
    etiquetaEstado: "Activo · 14 zonas clave",
    lugares: [
      { id: "unah", nombre: "Ciudad Universitaria (UNAH)", zona: "Blvd. Suyapa", lat: 14.0849, lng: -87.1636 },
      { id: "kennedy", nombre: "Col. Kennedy", zona: "Sector Este", lat: 14.0604, lng: -87.1753 },
      { id: "res_honduras", nombre: "Res. Honduras", zona: "Salida a Danlí", lat: 14.0518, lng: -87.1526 },
      { id: "morazan", nombre: "Blvd. Morazán", zona: "Zona Comercial", lat: 14.1016, lng: -87.1859 },
      { id: "miraflores", nombre: "Col. Miraflores", zona: "Blvd. Fuerzas Armadas", lat: 14.0725, lng: -87.1895 },
      { id: "ccg", nombre: "Centro Cívico Gubernamental", zona: "Blvd. Juan Pablo II", lat: 14.0867, lng: -87.1904 },
      { id: "hatillo", nombre: "El Hatillo", zona: "Zona Norte / Pendiente", lat: 14.1422, lng: -87.1752 },
      { id: "metropolis", nombre: "Torre Metrópolis", zona: "Blvd. Suyapa", lat: 14.0928, lng: -87.1837 },
      { id: "loarque", nombre: "Col. Loarque", zona: "Salida al Sur", lat: 14.0345, lng: -87.2116 },
      { id: "hospital_escuela", nombre: "Hospital Escuela", zona: "Blvd. Suyapa / Centro", lat: 14.1052, lng: -87.1986 },
      { id: "multiplaza", nombre: "Mall Multiplaza", zona: "Blvd. Juan Pablo II", lat: 14.0906, lng: -87.1869 },
      { id: "toncontin", nombre: "Aeropuerto Toncontín / Prado", zona: "Sector Sur", lat: 14.0608, lng: -87.2172 },
      { id: "cascadas", nombre: "Cascadas Mall / Anillo Periférico", zona: "Blvd. Fuerzas Armadas", lat: 14.0752, lng: -87.2131 },
      { id: "palmira", nombre: "Col. Palmira / Centro Histórico", zona: "Centro", lat: 14.1046, lng: -87.2039 },
    ],
    rutasRapidas: [
      { id: "r1", origenId: "kennedy", destinoId: "unah", etiqueta: "Col. Kennedy → UNAH", distanciaKm: 8.4, uberMediaL: 170 },
      { id: "r2", origenId: "res_honduras", destinoId: "morazan", etiqueta: "Res. Honduras → Blvd. Morazán", distanciaKm: 11.2, uberMediaL: 185 },
      { id: "r3", origenId: "miraflores", destinoId: "ccg", etiqueta: "Miraflores → Centro Cívico", distanciaKm: 6.5, uberMediaL: 150 },
      { id: "r4", origenId: "hatillo", destinoId: "metropolis", etiqueta: "El Hatillo → Torre Metrópolis", distanciaKm: 12.8, uberMediaL: 195 },
      { id: "r5", origenId: "loarque", destinoId: "unah", etiqueta: "Col. Loarque → UNAH", distanciaKm: 9.6, uberMediaL: 175 },
      { id: "r6", origenId: "cascadas", destinoId: "hospital_escuela", etiqueta: "Cascadas → Hospital Escuela", distanciaKm: 7.4, uberMediaL: 160 },
    ],
  },
  {
    id: "cortes",
    nombre: "Cortés",
    ciudadPrincipal: "San Pedro Sula",
    disponible: true,
    etiquetaEstado: "Expansión · Vista previa",
    lugares: [
      { id: "unah_vs", nombre: "UNAH-VS (Valle de Sula)", zona: "Sector Noroeste", lat: 15.5318, lng: -88.0372 },
      { id: "trejo", nombre: "Col. Trejo / Circunvalación", zona: "Centro-Oeste", lat: 15.5008, lng: -88.0378 },
      { id: "altara", nombre: "Altara / Blvd. Mackay", zona: "Norte", lat: 15.5462, lng: -88.0422 },
      { id: "centro_sps", nombre: "Parque Central SPS", zona: "Centro", lat: 15.5048, lng: -88.0250 },
      { id: "city_mall_sps", nombre: "City Mall SPS", zona: "Blvd. del Sur", lat: 15.4858, lng: -88.0285 },
    ],
    rutasRapidas: [
      { id: "sps1", origenId: "city_mall_sps", destinoId: "unah_vs", etiqueta: "City Mall → UNAH-VS", distanciaKm: 9.2, uberMediaL: 165 },
      { id: "sps2", origenId: "trejo", destinoId: "altara", etiqueta: "Col. Trejo → Altara", distanciaKm: 7.8, uberMediaL: 155 },
    ],
  },
  {
    id: "comayagua",
    nombre: "Comayagua",
    ciudadPrincipal: "Comayagua",
    disponible: false,
    etiquetaEstado: "Próximamente · Fase 2",
    lugares: [],
    rutasRapidas: [],
  },
  {
    id: "atlantida",
    nombre: "Atlántida",
    ciudadPrincipal: "La Ceiba",
    disponible: false,
    etiquetaEstado: "Próximamente · Fase 2",
    lugares: [],
    rutasRapidas: [],
  },
];

/**
 * Estima distancia vial urbana (km) entre dos lugares usando Haversine x 1.38 (trazado vial real).
 * Si coincide con una ruta rapida calibrada, usa su distancia exacta.
 */
export function estimarTrayecto(
  depto: DepartamentoConfig,
  origenId: string,
  destinoId: string,
): { distanciaKm: number; uberMediaL: number; etiqueta: string } {
  const origen = depto.lugares.find((l) => l.id === origenId);
  const destino = depto.lugares.find((l) => l.id === destinoId);
  if (!origen || !destino || origen.id === destino.id) {
    return { distanciaKm: 8.4, uberMediaL: 170, etiqueta: "Trayecto personalizado" };
  }

  const preset = depto.rutasRapidas.find(
    (r) =>
      (r.origenId === origenId && r.destinoId === destinoId) ||
      (r.origenId === destinoId && r.destinoId === origenId),
  );
  if (preset) {
    return {
      distanciaKm: preset.distanciaKm,
      uberMediaL: preset.uberMediaL,
      etiqueta: `${origen.nombre} → ${destino.nombre}`,
    };
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(destino.lat - origen.lat);
  const dLng = toRad(destino.lng - origen.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(origen.lat)) * Math.cos(toRad(destino.lat)) * Math.sin(dLng / 2) ** 2;
  const straightKm = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const roadKm = Math.max(2.2, Number((straightKm * 1.42).toFixed(1)));
  // Tarifa de referencia Taxi/Uber en Tegucigalpa (rango base L 130 - L 230)
  const uberMediaL = Math.round(Math.min(230, Math.max(130, 105 + roadKm * 7.8)));

  return {
    distanciaKm: roadKm,
    uberMediaL,
    etiqueta: `${origen.nombre} → ${destino.nombre}`,
  };
}
