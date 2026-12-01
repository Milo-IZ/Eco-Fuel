"""
Generador de base de datos SQLite, SQL, CSV y JSON para EcoFuel (UNAH · IS-910).
Combina registros oficiales de EPA FuelEconomy.gov (2006-2026) convertidos a km/galon
con fichas tecnicas de modelos populares en Tegucigalpa / Honduras (Hilux, L200, Picanto, etc.).
"""

import csv
import json
import os
import sqlite3
from collections import Counter

EPA_CSV_PATH = r"C:\Users\Emilio Molina\.gemini\antigravity-cli\brain\33caaec9-661e-4c53-b8e9-6cb8c62d1be7\scratch\vehicles.csv"
OUT_DIR = r"E:\Proyectos\Proyecto_Teoria\data"
os.makedirs(OUT_DIR, exist_ok=True)

MILES_TO_KM = 1.60934

# Precios de referencia SEN Honduras 2026 (Lempiras/galon) y factores de emision EPA (2024)
COMBUSTIBLES = [
    (1, "Gasolina Regular", 97.85, 1.85, 8.89, "SEN Honduras (2026) / EPA (2024)", "2026-11-21"),
    (2, "Gasolina Superior", 106.40, 2.05, 8.89, "SEN Honduras (2026) / EPA (2024)", "2026-11-21"),
    (3, "Diésel", 91.20, 1.75, 10.18, "SEN Honduras (2026) / EPA (2024)", "2026-11-21"),
]

FUEL_MAP = {
    "Regular Gasoline": (1, "Gasolina Regular"),
    "Midgrade Gasoline": (1, "Gasolina Regular"),
    "Premium Gasoline": (2, "Gasolina Superior"),
    "Diesel": (3, "Diésel"),
}

# Seleccion de modelos reales muy comunes en Tegucigalpa a lo largo de multiples anos (2000-2026)
# Formato: (make, model_keywords_exact_or_prefix, target_years, optional_fuel_filter)
EPA_TARGETS = [
    # --- TOYOTA ---
    ("Toyota", ["Corolla"], [2000, 2004, 2008, 2012, 2016, 2020, 2024, 2026], None),
    ("Toyota", ["Corolla Hybrid"], [2020, 2024, 2026], None),
    ("Toyota", ["Echo"], [2000, 2003, 2005], None),
    ("Toyota", ["Yaris"], [2007, 2010, 2014, 2018, 2020], None),
    ("Toyota", ["Camry"], [2001, 2006, 2010, 2015, 2020, 2025], None),
    ("Toyota", ["Prius"], [2005, 2012, 2017, 2023, 2025], None),
    ("Toyota", ["RAV4"], [2001, 2005, 2009, 2014, 2019, 2023, 2025], None),
    ("Toyota", ["RAV4 Hybrid"], [2020, 2024], None),
    ("Toyota", ["Corolla Cross"], [2022, 2025], None),
    ("Toyota", ["4Runner"], [2001, 2006, 2012, 2018, 2024], None),
    ("Toyota", ["Tacoma"], [2001, 2006, 2010, 2016, 2021, 2025], None),
    # --- HONDA ---
    ("Honda", ["Civic"], [2000, 2004, 2008, 2012, 2017, 2021, 2025], None),
    ("Honda", ["Fit"], [2007, 2011, 2015, 2020], None),
    ("Honda", ["Accord"], [2001, 2006, 2012, 2018, 2024], None),
    ("Honda", ["CR-V"], [2001, 2005, 2008, 2013, 2018, 2022, 2025], None),
    ("Honda", ["HR-V"], [2016, 2020, 2024], None),
    ("Honda", ["Pilot"], [2004, 2009, 2014, 2020, 2025], None),
    # --- HYUNDAI ---
    ("Hyundai", ["Elantra"], [2001, 2006, 2012, 2016, 2020, 2024, 2026], None),
    ("Hyundai", ["Accent"], [2001, 2006, 2012, 2017, 2022], None),
    ("Hyundai", ["Sonata"], [2003, 2008, 2015, 2020, 2024], None),
    ("Hyundai", ["Tucson"], [2005, 2009, 2012, 2017, 2022, 2025], None),
    ("Hyundai", ["Santa Fe"], [2002, 2007, 2014, 2019, 2024], None),
    ("Hyundai", ["Kona"], [2019, 2024], None),
    ("Hyundai", ["Venue"], [2020, 2024], None),
    # --- KIA ---
    ("Kia", ["Rio"], [2002, 2007, 2013, 2018, 2023], None),
    ("Kia", ["Forte"], [2010, 2014, 2019, 2024], None),
    ("Kia", ["Soul"], [2010, 2015, 2020, 2024], None),
    ("Kia", ["Sportage"], [2001, 2007, 2013, 2018, 2023, 2026], None),
    ("Kia", ["Sorento"], [2004, 2009, 2015, 2020, 2025], None),
    ("Kia", ["Seltos"], [2021, 2025], None),
    # --- NISSAN ---
    ("Nissan", ["Sentra"], [2001, 2006, 2012, 2017, 2021, 2025], None),
    ("Nissan", ["Versa"], [2007, 2014, 2019, 2024], None),
    ("Nissan", ["Altima"], [2002, 2008, 2015, 2020, 2024], None),
    ("Nissan", ["Kicks"], [2019, 2024, 2026], None),
    ("Nissan", ["Rogue"], [2008, 2014, 2019, 2024], None),
    ("Nissan", ["Frontier"], [2001, 2006, 2012, 2018, 2024], None),
    # --- MAZDA ---
    ("Mazda", ["Protege"], [2000, 2003], None),
    ("Mazda", ["3"], [2005, 2009, 2012, 2017, 2022, 2025], None),
    ("Mazda", ["CX-5"], [2013, 2017, 2020, 2025], None),
    ("Mazda", ["CX-30"], [2021, 2025], None),
    # --- FORD ---
    ("Ford", ["Fiesta"], [2011, 2015, 2018], None),
    ("Ford", ["Focus"], [2001, 2006, 2012, 2017], None),
    ("Ford", ["Escape"], [2002, 2006, 2010, 2015, 2020, 2025], None),
    ("Ford", ["Explorer"], [2002, 2007, 2014, 2020, 2025], None),
    ("Ford", ["Ranger"], [2001, 2006, 2011, 2019, 2024], None),
    ("Ford", ["F150"], [2002, 2008, 2015, 2021, 2025], None),
    # --- CHEVROLET ---
    ("Chevrolet", ["Aveo"], [2005, 2009], None),
    ("Chevrolet", ["Spark"], [2014, 2019, 2022], None),
    ("Chevrolet", ["Cruze"], [2011, 2014, 2018], None),
    ("Chevrolet", ["Trax"], [2016, 2021, 2025], None),
    ("Chevrolet", ["Equinox"], [2006, 2011, 2016, 2021, 2025], None),
    ("Chevrolet", ["Colorado"], [2017, 2021], "Diesel"),
    ("Chevrolet", ["Silverado"], [2021, 2024], "Diesel"),
    # --- VOLKSWAGEN ---
    ("Volkswagen", ["Jetta"], [2001, 2006, 2014, 2019, 2024], None),
    ("Volkswagen", ["Jetta"], [2002, 2006, 2013, 2015], "Diesel"),
    ("Volkswagen", ["Tiguan"], [2010, 2016, 2021, 2025], None),
    ("Volkswagen", ["GTI"], [2007, 2018, 2023], "Premium Gasoline"),
    # --- MITSUBISHI ---
    ("Mitsubishi", ["Lancer"], [2002, 2006, 2010, 2015], None),
    ("Mitsubishi", ["Mirage"], [2001, 2015, 2020, 2024], None),
    ("Mitsubishi", ["Outlander"], [2004, 2010, 2016, 2022, 2025], None),
    # --- SUBARU & JEEP ---
    ("Subaru", ["Impreza"], [2004, 2010, 2016, 2022], None),
    ("Subaru", ["Forester"], [2003, 2009, 2016, 2022, 2025], None),
    ("Jeep", ["Compass"], [2008, 2018, 2023], None),
    ("Jeep", ["Wrangler"], [2002, 2008, 2015, 2021, 2024], None),
    ("Jeep", ["Grand Cherokee"], [2002, 2007], None),
    ("Jeep", ["Grand Cherokee"], [2008, 2016, 2019], "Diesel"),
    # --- PREMIUM / GASOLINA SUPERIOR (Turismos y SUVs turbo/lujo comunes en TGU) ---
    ("BMW", ["325i"], [2003], "Premium Gasoline"),
    ("BMW", ["330i"], [2018, 2022, 2025], "Premium Gasoline"),
    ("BMW", ["X3"], [2006, 2018, 2023], "Premium Gasoline"),
    ("Mercedes-Benz", ["C230"], [2005], "Premium Gasoline"),
    ("Mercedes-Benz", ["C300"], [2010, 2017, 2022], "Premium Gasoline"),
    ("Mercedes-Benz", ["GLC300"], [2019, 2024], "Premium Gasoline"),
    ("Audi", ["A4"], [2005, 2018, 2023], "Premium Gasoline"),
    ("Audi", ["Q5"], [2011, 2019, 2024], "Premium Gasoline"),
    ("Acura", ["RDX"], [2019, 2024], "Premium Gasoline"),
    ("Lexus", ["NX"], [2019, 2024], "Premium Gasoline"),
    ("Honda", ["Civic"], [2019, 2023], "Premium Gasoline"),
    ("Subaru", ["WRX"], [2019, 2024], "Premium Gasoline"),
    ("Ram", ["1500"], [2020, 2023], "Diesel"),
]

# Complemento curado de modelos clave en Honduras no comercializados en EE.UU. (fichas tecnicas fabricante)
HONDURAS_REGIONAL_MODELS = [
    # (marca, modelo, anio, categoria, motor_l, cilindros, transmision, comb_id, comb_nom, km_gal_ciudad, km_gal_carretera, km_gal_comb)
    ("Toyota", "Hilux 2.8D 4x4", 2002, "Pick-up", 2.8, 4, "Manual 5 vel.", 3, "Diésel", 26.5, 33.5, 29.5),
    ("Toyota", "Hilux 2.5D 4x4", 2007, "Pick-up", 2.5, 4, "Manual 5 vel.", 3, "Diésel", 29.0, 36.5, 32.2),
    ("Toyota", "Hilux 3.0D SRV 4x4", 2012, "Pick-up", 3.0, 4, "Manual 5 vel.", 3, "Diésel", 27.8, 35.2, 31.0),
    ("Toyota", "Hilux 2.4D 4x4", 2016, "Pick-up", 2.4, 4, "Manual 6 vel.", 3, "Diésel", 30.5, 38.0, 33.8),
    ("Toyota", "Hilux 2.4D 4x4", 2021, "Pick-up", 2.4, 4, "Automática 6 vel.", 3, "Diésel", 29.8, 37.2, 32.8),
    ("Toyota", "Hilux 2.8D SRV 4x4", 2024, "Pick-up", 2.8, 4, "Automática 6 vel.", 3, "Diésel", 28.5, 36.5, 31.8),
    ("Toyota", "Land Cruiser Prado 3.0D", 2005, "SUV", 3.0, 4, "Automática 4 vel.", 3, "Diésel", 24.0, 31.0, 27.0),
    ("Toyota", "Land Cruiser Prado 2.8D", 2021, "SUV", 2.8, 4, "Automática 6 vel.", 3, "Diésel", 26.5, 34.0, 29.5),
    ("Toyota", "Fortuner 2.8D 4x4", 2022, "SUV", 2.8, 4, "Automática 6 vel.", 3, "Diésel", 27.5, 35.0, 30.6),
    ("Toyota", "Raize 1.2L", 2023, "SUV", 1.2, 3, "Automática CVT", 1, "Gasolina Regular", 48.0, 58.0, 52.5),
    ("Toyota", "Rush 1.5L", 2021, "SUV", 1.5, 4, "Automática 4 vel.", 1, "Gasolina Regular", 39.0, 48.0, 43.0),
    ("Toyota", "Yaris Sedán 1.5L", 2024, "Turismo", 1.5, 4, "Automática CVT", 1, "Gasolina Regular", 46.5, 58.0, 51.5),
    ("Mitsubishi", "L200 2.5D 4x4", 2006, "Pick-up", 2.5, 4, "Manual 5 vel.", 3, "Diésel", 27.5, 35.0, 30.8),
    ("Mitsubishi", "L200 2.4D 4x4", 2018, "Pick-up", 2.4, 4, "Manual 6 vel.", 3, "Diésel", 30.0, 38.5, 33.5),
    ("Mitsubishi", "L200 2.4D 4x4", 2024, "Pick-up", 2.4, 4, "Automática 6 vel.", 3, "Diésel", 29.5, 37.8, 33.0),
    ("Isuzu", "D-Max 3.0D 4x4", 2006, "Pick-up", 3.0, 4, "Manual 5 vel.", 3, "Diésel", 27.0, 34.5, 30.2),
    ("Isuzu", "D-Max 3.0D 4x4", 2019, "Pick-up", 3.0, 4, "Manual 6 vel.", 3, "Diésel", 29.0, 37.5, 32.5),
    ("Isuzu", "D-Max 3.0D 4x4", 2024, "Pick-up", 3.0, 4, "Automática 6 vel.", 3, "Diésel", 28.5, 36.8, 32.0),
    ("Nissan", "Frontier D22 2.5D 4x4", 2005, "Pick-up", 2.5, 4, "Manual 5 vel.", 3, "Diésel", 27.2, 34.8, 30.5),
    ("Nissan", "NP300 Frontier 2.5D 4x4", 2020, "Pick-up", 2.5, 4, "Manual 6 vel.", 3, "Diésel", 29.2, 37.0, 32.4),
    ("Nissan", "NP300 Frontier 2.5D 4x4", 2024, "Pick-up", 2.5, 4, "Automática 7 vel.", 3, "Diésel", 28.8, 36.5, 32.0),
    ("Kia", "Picanto 1.1L", 2007, "Compacto", 1.1, 4, "Manual 5 vel.", 1, "Gasolina Regular", 47.0, 58.0, 51.8),
    ("Kia", "Picanto 1.2L", 2018, "Compacto", 1.2, 4, "Manual 5 vel.", 1, "Gasolina Regular", 50.0, 62.0, 55.0),
    ("Kia", "Picanto 1.2L", 2024, "Compacto", 1.2, 4, "Automática 4 vel.", 1, "Gasolina Regular", 48.0, 59.0, 53.0),
    ("Hyundai", "Atos Prime 1.1L", 2005, "Compacto", 1.1, 4, "Manual 5 vel.", 1, "Gasolina Regular", 46.0, 57.0, 50.8),
    ("Hyundai", "Grand i10 1.2L", 2019, "Compacto", 1.2, 4, "Manual 5 vel.", 1, "Gasolina Regular", 49.0, 61.0, 54.0),
    ("Hyundai", "Grand i10 1.2L", 2024, "Compacto", 1.2, 4, "Automática 4 vel.", 1, "Gasolina Regular", 47.5, 58.5, 52.0),
    ("Suzuki", "Swift 1.2L", 2022, "Compacto", 1.2, 4, "Automática CVT", 1, "Gasolina Regular", 51.0, 63.0, 56.0),
    ("Suzuki", "Jimny 1.5L 4x4", 2023, "SUV", 1.5, 4, "Automática 4 vel.", 1, "Gasolina Regular", 36.5, 44.0, 39.8),
]


def classify_vclass(vclass: str, model: str) -> str:
    vc = (vclass or "").lower()
    m = (model or "").lower()
    if "hybrid" in m or "prius" in m:
        return "Híbrido"
    if "pickup" in vc or "truck" in vc:
        return "Pick-up"
    if "sport utility" in vc or "suv" in vc or "van" in vc:
        return "SUV"
    if "minicompact" in vc or "subcompact" in vc:
        return "Compacto"
    return "Turismo"


def clean_trany(trany: str) -> str:
    if not trany:
        return "Automática"
    t = trany.replace("Automatic", "Automática").replace("Manual", "Manual")
    t = t.replace("(variable gear ratios)", "(CVT)").replace("spd", "vel.")
    return t


def load_epa_rows():
    rows = []
    with open(EPA_CSV_PATH, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try:
                y = int(r["year"])
            except ValueError:
                continue
            if y < 2000 or y > 2026:
                continue
            ft = r["fuelType1"]
            if ft not in FUEL_MAP:
                continue
            try:
                comb = float(r["comb08"])
                city = float(r["city08"])
                hwy = float(r["highway08"])
                displ = float(r["displ"]) if r["displ"] else 0.0
                cyl = int(float(r["cylinders"])) if r["cylinders"] else 4
            except ValueError:
                continue
            if comb <= 0 or displ <= 0:
                continue
            r["_year"] = y
            r["_comb"] = comb
            r["_city"] = city
            r["_hwy"] = hwy
            r["_displ"] = displ
            r["_cyl"] = cyl
            rows.append(r)
    return rows


def match_model(row_model: str, target_names: list[str]) -> bool:
    rm = row_model.strip().lower()
    for t in target_names:
        tl = t.lower()
        # Evita mezclar modelos distintos (ej. Corolla vs Corolla Cross, RAV4 vs RAV4 Prime)
        if rm == tl:
            return True
        if rm.startswith(tl + " "):
            rest = rm[len(tl) + 1 :]
            # Permitir sufijos de traccion/carroceria comunes, excluir variantes distintas
            blocked = ("cross", "hybrid", "prime", "plug-in", "phev", "type r", "si", "raptor", "lightning", "ev", "srt", "hellcat")
            if any(b in rest for b in blocked) and not any(b in tl for b in blocked):
                continue
            return True
    return False


def pick_best_epa_row(candidates):
    # Preferir transmision automatica y cilindrada mas comun (mediana/menor) con FWD/2WD
    def score(r):
        s = 0
        if "Auto" in (r.get("trany") or ""):
            s += 2
        if "Front" in (r.get("drive") or "") or "2-Wheel" in (r.get("drive") or ""):
            s += 1
        return (s, -r["_displ"], r["_comb"])

    candidates.sort(key=score, reverse=True)
    return candidates[0]


def build_vehicles():
    epa_rows = load_epa_rows()
    by_make = {}
    for r in epa_rows:
        by_make.setdefault(r["make"], []).append(r)

    selected = []
    seen_keys = set()

    for make, model_names, years, fuel_filter in EPA_TARGETS:
        make_rows = by_make.get(make, [])
        for y in years:
            # Buscar exacto en el ano y; si no existe ese ano exacto, buscar +-1 ano
            matched = []
            for delta in (0, -1, 1):
                ty = y + delta
                matched = [
                    r
                    for r in make_rows
                    if r["_year"] == ty
                    and match_model(r["model"], model_names)
                    and (fuel_filter is None or r["fuelType1"] == fuel_filter)
                ]
                if matched:
                    break
            if not matched:
                continue

            best = pick_best_epa_row(matched)
            comb_id, comb_nom = FUEL_MAP[best["fuelType1"]]
            dedup_key = (best["make"], model_names[0], best["_year"], comb_id, round(best["_displ"], 1))
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)

            city_km = round(best["_city"] * MILES_TO_KM, 2)
            hwy_km = round(best["_hwy"] * MILES_TO_KM, 2)
            comb_km = round(best["_comb"] * MILES_TO_KM, 2)
            co2_gpm = float(best["co2TailpipeGpm"]) if best.get("co2TailpipeGpm") else 0.0
            factor_co2 = 10.18 if comb_id == 3 else 8.89
            co2_g_km = round(co2_gpm / MILES_TO_KM, 1) if co2_gpm > 0 else round((factor_co2 * 1000.0) / comb_km, 1)

            selected.append(
                {
                    "marca": best["make"],
                    "modelo": best["model"].strip(),
                    "anio": best["_year"],
                    "categoria": classify_vclass(best["VClass"], best["model"]),
                    "motor_litros": round(best["_displ"], 1),
                    "cilindros": best["_cyl"],
                    "transmision": clean_trany(best["trany"]),
                    "combustible_id": comb_id,
                    "combustible_nombre": comb_nom,
                    "mpg_ciudad": round(best["_city"], 1),
                    "mpg_carretera": round(best["_hwy"], 1),
                    "mpg_combinado": round(best["_comb"], 1),
                    "km_gal_ciudad": city_km,
                    "km_gal_carretera": hwy_km,
                    "km_gal_combinado": comb_km,
                    "co2_g_por_km": co2_g_km,
                    "fuente": "EPA FuelEconomy.gov",
                    "epa_vehicle_id": int(best["id"]),
                }
            )

    # Agregar modelos regionales clave de Honduras
    for (marca, modelo, anio, cat, motor_l, cil, tran, comb_id, comb_nom, km_c, km_h, km_comb) in HONDURAS_REGIONAL_MODELS:
        factor_co2 = 10.18 if comb_id == 3 else 8.89
        co2_g_km = round((factor_co2 * 1000.0) / km_comb, 1)
        selected.append(
            {
                "marca": marca,
                "modelo": modelo,
                "anio": anio,
                "categoria": cat,
                "motor_litros": motor_l,
                "cilindros": cil,
                "transmision": tran,
                "combustible_id": comb_id,
                "combustible_nombre": comb_nom,
                "mpg_ciudad": round(km_c / MILES_TO_KM, 1),
                "mpg_carretera": round(km_h / MILES_TO_KM, 1),
                "mpg_combinado": round(km_comb / MILES_TO_KM, 1),
                "km_gal_ciudad": km_c,
                "km_gal_carretera": km_h,
                "km_gal_combinado": km_comb,
                "co2_g_por_km": co2_g_km,
                "fuente": "Ficha técnica oficial (HN)",
                "epa_vehicle_id": None,
            }
        )

    selected.sort(key=lambda x: (x["marca"], x["modelo"], x["anio"]))
    for idx, item in enumerate(selected, start=1):
        item["id"] = idx
    return selected


SCHEMA_SQL = """-- ============================================================================
-- Base de Datos EcoFuel (SQLite 3)
-- Proyecto: Simulador de ahorro de combustible y gastos de transporte (UNAH IS-910)
-- Fuentes: EPA FuelEconomy.gov (2000-2026), SEN Honduras (2026), EPA CO2 (2024)
-- ============================================================================

PRAGMA foreign_keys = ON;

DROP VIEW IF EXISTS v_vehiculos_simulador;
DROP TABLE IF EXISTS simulaciones;
DROP TABLE IF EXISTS rutas_referencia;
DROP TABLE IF EXISTS factores_trafico;
DROP TABLE IF EXISTS vehiculos;
DROP TABLE IF EXISTS combustibles;

CREATE TABLE combustibles (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  precio_lempiras_galon REAL NOT NULL,
  variacion_semanal_std_l REAL NOT NULL,
  factor_co2_kg_por_galon REAL NOT NULL,
  fuente TEXT NOT NULL,
  fecha_actualizacion TEXT NOT NULL
);

CREATE TABLE vehiculos (
  id INTEGER PRIMARY KEY,
  marca TEXT NOT NULL,
  modelo TEXT NOT NULL,
  anio INTEGER NOT NULL CHECK (anio BETWEEN 2000 AND 2030),
  categoria TEXT NOT NULL CHECK (categoria IN ('Compacto', 'Turismo', 'SUV', 'Pick-up', 'Híbrido')),
  motor_litros REAL NOT NULL,
  cilindros INTEGER NOT NULL,
  transmision TEXT NOT NULL,
  combustible_id INTEGER NOT NULL REFERENCES combustibles(id),
  combustible_nombre TEXT NOT NULL,
  mpg_ciudad REAL NOT NULL,
  mpg_carretera REAL NOT NULL,
  mpg_combinado REAL NOT NULL,
  km_gal_ciudad REAL NOT NULL,
  km_gal_carretera REAL NOT NULL,
  km_gal_combinado REAL NOT NULL,
  co2_g_por_km REAL NOT NULL,
  fuente TEXT NOT NULL,
  epa_vehicle_id INTEGER
);

CREATE INDEX idx_vehiculos_marca_modelo ON vehiculos(marca, modelo);
CREATE INDEX idx_vehiculos_anio ON vehiculos(anio);
CREATE INDEX idx_vehiculos_combustible ON vehiculos(combustible_id);
CREATE INDEX idx_vehiculos_categoria ON vehiculos(categoria);

-- Distribucion triangular de congestion vial por horario en Tegucigalpa (Law, 2015)
CREATE TABLE factores_trafico (
  id INTEGER PRIMARY KEY,
  franja_horaria TEXT NOT NULL UNIQUE,
  descripcion TEXT NOT NULL,
  factor_min REAL NOT NULL,
  factor_moda REAL NOT NULL,
  factor_max REAL NOT NULL,
  recargo_tarifa_uber_pct REAL NOT NULL
);

-- Rutas cotidianas de referencia en Tegucigalpa, M.D.C.
CREATE TABLE rutas_referencia (
  id INTEGER PRIMARY KEY,
  origen TEXT NOT NULL,
  destino TEXT NOT NULL,
  distancia_km_ida REAL NOT NULL,
  tarifa_uber_min_l REAL NOT NULL,
  tarifa_uber_media_l REAL NOT NULL,
  tarifa_uber_max_l REAL NOT NULL
);

-- Tabla para registrar corridas Monte Carlo del simulador
CREATE TABLE simulaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en TEXT NOT NULL DEFAULT (datetime('now')),
  vehiculo_id INTEGER NOT NULL REFERENCES vehiculos(id),
  ruta_id INTEGER REFERENCES rutas_referencia(id),
  distancia_km_ida REAL NOT NULL,
  cuota_pasajero_l REAL NOT NULL,
  horizonte_dias INTEGER NOT NULL,
  iteraciones_mc INTEGER NOT NULL DEFAULT 1000,
  franja_horaria TEXT NOT NULL,
  recuperacion_conductor_pct REAL,
  galones_ahorrados REAL,
  ahorro_pasajero_l REAL,
  co2_evitado_kg REAL
);

-- Vista lista para el simulador EcoFuel
CREATE VIEW v_vehiculos_simulador AS
SELECT
  v.id,
  v.marca,
  v.modelo,
  v.anio,
  v.categoria,
  v.motor_litros,
  v.cilindros,
  v.transmision,
  c.nombre AS combustible,
  c.precio_lempiras_galon,
  c.factor_co2_kg_por_galon,
  v.km_gal_ciudad,
  v.km_gal_carretera,
  v.km_gal_combinado,
  ROUND(c.precio_lempiras_galon / v.km_gal_combinado, 2) AS costo_base_l_por_km,
  ROUND(c.precio_lempiras_galon / v.km_gal_ciudad, 2) AS costo_ciudad_l_por_km,
  v.co2_g_por_km,
  v.fuente,
  v.epa_vehicle_id
FROM vehiculos v
JOIN combustibles c ON c.id = v.combustible_id;
"""

FACTORES_TRAFICO = [
    (1, "Fluido (10:00 – 11:30 / 14:00 – 15:30)", "Tránsito ligero fuera de hora pico", 1.00, 1.05, 1.12, 0.00),
    (2, "Moderado (12:00 – 13:30)", "Congestión media en bulevares principales", 1.08, 1.16, 1.24, 0.08),
    (3, "Hora pico AM (06:30 – 08:30)", "Alta congestión hacia UNAH y centros de trabajo", 1.18, 1.26, 1.38, 0.15),
    (4, "Hora pico PM (17:00 – 19:30)", "Congestión crítica de salida en Tegucigalpa", 1.20, 1.30, 1.42, 0.20),
    (5, "Nocturno (20:00 – 22:30)", "Tráfico fluido con tarifa dinámica nocturna de Taxi/Uber", 1.00, 1.04, 1.10, 0.22),
]

RUTAS_REFERENCIA = [
    (1, "Col. Kennedy", "Ciudad Universitaria (UNAH)", 8.4, 150.0, 170.0, 190.0),
    (2, "Res. Honduras", "Blvd. Morazán", 11.2, 165.0, 185.0, 210.0),
    (3, "Col. Miraflores", "Centro Cívico Gubernamental", 6.5, 130.0, 150.0, 175.0),
    (4, "El Hatillo", "Torre Metrópolis", 12.8, 175.0, 195.0, 225.0),
    (5, "Col. Loarque", "Ciudad Universitaria (UNAH)", 9.6, 155.0, 175.0, 200.0),
    (6, "Res. Plaza", "Hospital Escuela / UNAH", 7.8, 145.0, 165.0, 185.0),
]


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def main():
    vehicles = build_vehicles()

    # 1. Crear SQLite real (ecofuel.db)
    db_path = os.path.join(OUT_DIR, "ecofuel.db")
    if os.path.exists(db_path):
        os.remove(db_path)

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executescript(SCHEMA_SQL)

    cur.executemany(
        "INSERT INTO combustibles VALUES (?, ?, ?, ?, ?, ?, ?)",
        COMBUSTIBLES,
    )
    cur.executemany(
        "INSERT INTO factores_trafico VALUES (?, ?, ?, ?, ?, ?, ?)",
        FACTORES_TRAFICO,
    )
    cur.executemany(
        "INSERT INTO rutas_referencia VALUES (?, ?, ?, ?, ?, ?, ?)",
        RUTAS_REFERENCIA,
    )
    cur.executemany(
        """INSERT INTO vehiculos (
            id, marca, modelo, anio, categoria, motor_litros, cilindros, transmision,
            combustible_id, combustible_nombre, mpg_ciudad, mpg_carretera, mpg_combinado,
            km_gal_ciudad, km_gal_carretera, km_gal_combinado, co2_g_por_km, fuente, epa_vehicle_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        [
            (
                v["id"], v["marca"], v["modelo"], v["anio"], v["categoria"],
                v["motor_litros"], v["cilindros"], v["transmision"],
                v["combustible_id"], v["combustible_nombre"],
                v["mpg_ciudad"], v["mpg_carretera"], v["mpg_combinado"],
                v["km_gal_ciudad"], v["km_gal_carretera"], v["km_gal_combinado"],
                v["co2_g_por_km"], v["fuente"], v["epa_vehicle_id"],
            )
            for v in vehicles
        ],
    )
    conn.commit()

    # Verificar vista SQL
    sample_view = cur.execute(
        "SELECT marca, modelo, anio, combustible, km_gal_combinado, costo_base_l_por_km, factor_co2_kg_por_galon FROM v_vehiculos_simulador LIMIT 5"
    ).fetchall()
    conn.close()

    # 2. Exportar SQL completo (schema + seed)
    sql_path = os.path.join(OUT_DIR, "ecofuel_schema_and_seed.sql")
    with open(sql_path, "w", encoding="utf-8") as f:
        f.write(SCHEMA_SQL.strip() + "\n\n")
        f.write("BEGIN TRANSACTION;\n\n")
        for row in COMBUSTIBLES:
            f.write(f"INSERT INTO combustibles VALUES ({', '.join(sql_val(x) for x in row)});\n")
        f.write("\n")
        for row in FACTORES_TRAFICO:
            f.write(f"INSERT INTO factores_trafico VALUES ({', '.join(sql_val(x) for x in row)});\n")
        f.write("\n")
        for row in RUTAS_REFERENCIA:
            f.write(f"INSERT INTO rutas_referencia VALUES ({', '.join(sql_val(x) for x in row)});\n")
        f.write("\n")
        for v in vehicles:
            vals = [
                v["id"], v["marca"], v["modelo"], v["anio"], v["categoria"],
                v["motor_litros"], v["cilindros"], v["transmision"],
                v["combustible_id"], v["combustible_nombre"],
                v["mpg_ciudad"], v["mpg_carretera"], v["mpg_combinado"],
                v["km_gal_ciudad"], v["km_gal_carretera"], v["km_gal_combinado"],
                v["co2_g_por_km"], v["fuente"], v["epa_vehicle_id"],
            ]
            f.write(f"INSERT INTO vehiculos VALUES ({', '.join(sql_val(x) for x in vals)});\n")
        f.write("\nCOMMIT;\n")

    # 3. Exportar CSV (UTF-8 BOM para Excel en espanol)
    csv_path = os.path.join(OUT_DIR, "vehiculos_ecofuel.csv")
    fields = [
        "id", "marca", "modelo", "anio", "categoria", "motor_litros", "cilindros",
        "transmision", "combustible_id", "combustible_nombre",
        "km_gal_ciudad", "km_gal_carretera", "km_gal_combinado",
        "mpg_ciudad", "mpg_carretera", "mpg_combinado",
        "co2_g_por_km", "fuente", "epa_vehicle_id",
    ]
    with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(vehicles)

    # 4. Exportar JSON
    json_path = os.path.join(OUT_DIR, "vehiculos_ecofuel.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "meta": {
                    "proyecto": "EcoFuel — Simulador de ahorro de combustible y transporte compartido",
                    "total_vehiculos": len(vehicles),
                    "rango_anios": [min(v["anio"] for v in vehicles), max(v["anio"] for v in vehicles)],
                    "fuentes": ["EPA FuelEconomy.gov (2000-2026)", "SEN Honduras (2026)", "EPA CO2 (2024)", "Fichas técnicas oficiales (HN)"],
                },
                "combustibles": [
                    {
                        "id": c[0], "nombre": c[1], "precio_lempiras_galon": c[2],
                        "variacion_semanal_std_l": c[3], "factor_co2_kg_por_galon": c[4],
                    }
                    for c in COMBUSTIBLES
                ],
                "vehiculos": vehicles,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )

    # Reporte resumen
    by_fuel = Counter(v["combustible_nombre"] for v in vehicles)
    by_cat = Counter(v["categoria"] for v in vehicles)
    by_src = Counter(v["fuente"] for v in vehicles)
    years = [v["anio"] for v in vehicles]
    print(f"TOTAL VEHICULOS: {len(vehicles)}")
    print(f"RANGO ANIOS: {min(years)} - {max(years)}")
    print("POR COMBUSTIBLE:", dict(by_fuel))
    print("POR CATEGORIA:", dict(by_cat))
    print("POR FUENTE:", dict(by_src))
    print("MUESTRA VISTA SQL:", sample_view)


if __name__ == "__main__":
    main()
