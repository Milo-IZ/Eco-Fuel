-- ============================================================================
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

BEGIN TRANSACTION;

INSERT INTO combustibles VALUES (1, 'Gasolina Regular', 97.85, 1.85, 8.89, 'SEN Honduras (2026) / EPA (2024)', '2026-11-21');
INSERT INTO combustibles VALUES (2, 'Gasolina Superior', 106.4, 2.05, 8.89, 'SEN Honduras (2026) / EPA (2024)', '2026-11-21');
INSERT INTO combustibles VALUES (3, 'Diésel', 91.2, 1.75, 10.18, 'SEN Honduras (2026) / EPA (2024)', '2026-11-21');

INSERT INTO factores_trafico VALUES (1, 'Fluido (10:00 – 11:30 / 14:00 – 15:30)', 'Tránsito ligero fuera de hora pico', 1.0, 1.05, 1.12, 0.0);
INSERT INTO factores_trafico VALUES (2, 'Moderado (12:00 – 13:30)', 'Congestión media en bulevares principales', 1.08, 1.16, 1.24, 0.08);
INSERT INTO factores_trafico VALUES (3, 'Hora pico AM (06:30 – 08:30)', 'Alta congestión hacia UNAH y centros de trabajo', 1.18, 1.26, 1.38, 0.15);
INSERT INTO factores_trafico VALUES (4, 'Hora pico PM (17:00 – 19:30)', 'Congestión crítica de salida en Tegucigalpa', 1.2, 1.3, 1.42, 0.2);
INSERT INTO factores_trafico VALUES (5, 'Nocturno (20:00 – 22:30)', 'Tráfico fluido con tarifa dinámica nocturna de Taxi/Uber', 1.0, 1.04, 1.1, 0.22);

INSERT INTO rutas_referencia VALUES (1, 'Col. Kennedy', 'Ciudad Universitaria (UNAH)', 8.4, 150.0, 170.0, 190.0);
INSERT INTO rutas_referencia VALUES (2, 'Res. Honduras', 'Blvd. Morazán', 11.2, 165.0, 185.0, 210.0);
INSERT INTO rutas_referencia VALUES (3, 'Col. Miraflores', 'Centro Cívico Gubernamental', 6.5, 130.0, 150.0, 175.0);
INSERT INTO rutas_referencia VALUES (4, 'El Hatillo', 'Torre Metrópolis', 12.8, 175.0, 195.0, 225.0);
INSERT INTO rutas_referencia VALUES (5, 'Col. Loarque', 'Ciudad Universitaria (UNAH)', 9.6, 155.0, 175.0, 200.0);
INSERT INTO rutas_referencia VALUES (6, 'Res. Plaza', 'Hospital Escuela / UNAH', 7.8, 145.0, 165.0, 185.0);

INSERT INTO vehiculos VALUES (1, 'Acura', 'RDX AWD', 2024, 'SUV', 2.0, 4, 'Automática (S10)', 2, 'Gasolina Superior', 21.0, 27.0, 23.0, 33.8, 43.45, 37.01, 239.2, 'EPA FuelEconomy.gov', 47257);
INSERT INTO vehiculos VALUES (2, 'Acura', 'RDX FWD', 2019, 'SUV', 2.0, 4, 'Automática (S10)', 2, 'Gasolina Superior', 22.0, 28.0, 24.0, 35.41, 45.06, 38.62, 229.9, 'EPA FuelEconomy.gov', 40262);
INSERT INTO vehiculos VALUES (3, 'Audi', 'A4 Cabriolet', 2005, 'Compacto', 1.8, 4, 'Automática (CVT)', 2, 'Gasolina Superior', 20.0, 28.0, 23.0, 32.19, 45.06, 37.01, 240.1, 'EPA FuelEconomy.gov', 20587);
INSERT INTO vehiculos VALUES (4, 'Audi', 'A4 Ultra', 2018, 'Turismo', 2.0, 4, 'Automática (AM-S7)', 2, 'Gasolina Superior', 27.0, 37.0, 31.0, 43.45, 59.55, 49.89, 176.5, 'EPA FuelEconomy.gov', 39327);
INSERT INTO vehiculos VALUES (5, 'Audi', 'A4 quattro', 2023, 'Turismo', 2.0, 4, 'Automática (AM-S7)', 2, 'Gasolina Superior', 24.0, 33.0, 28.0, 38.62, 53.11, 45.06, 200.1, 'EPA FuelEconomy.gov', 45651);
INSERT INTO vehiculos VALUES (6, 'Audi', 'Q5', 2011, 'SUV', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 20.0, 27.0, 22.0, 32.19, 43.45, 35.41, 251.0, 'EPA FuelEconomy.gov', 30538);
INSERT INTO vehiculos VALUES (7, 'Audi', 'Q5', 2019, 'SUV', 2.0, 4, 'Automática (S7)', 2, 'Gasolina Superior', 22.0, 27.0, 24.0, 35.41, 43.45, 38.62, 231.2, 'EPA FuelEconomy.gov', 41123);
INSERT INTO vehiculos VALUES (8, 'Audi', 'Q5 quattro', 2024, 'SUV', 2.0, 4, 'Automática (AM-S7)', 2, 'Gasolina Superior', 23.0, 29.0, 26.0, 37.01, 46.67, 41.84, 215.0, 'EPA FuelEconomy.gov', 46701);
INSERT INTO vehiculos VALUES (9, 'BMW', '325i', 2003, 'Turismo', 2.5, 6, 'Automática (S5)', 2, 'Gasolina Superior', 18.0, 26.0, 21.0, 28.97, 41.84, 33.8, 263.0, 'EPA FuelEconomy.gov', 18468);
INSERT INTO vehiculos VALUES (10, 'BMW', '330i', 2018, 'Turismo', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 24.0, 34.0, 27.0, 38.62, 54.72, 43.45, 201.3, 'EPA FuelEconomy.gov', 39132);
INSERT INTO vehiculos VALUES (11, 'BMW', '330i Sedan', 2022, 'Turismo', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 26.0, 36.0, 30.0, 41.84, 57.94, 48.28, 185.2, 'EPA FuelEconomy.gov', 44181);
INSERT INTO vehiculos VALUES (12, 'BMW', '330i Sedan', 2025, 'Turismo', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 28.0, 35.0, 31.0, 45.06, 56.33, 49.89, 177.7, 'EPA FuelEconomy.gov', 48163);
INSERT INTO vehiculos VALUES (13, 'BMW', 'X3', 2006, 'SUV', 3.0, 6, 'Automática (S5)', 2, 'Gasolina Superior', 14.0, 21.0, 17.0, 22.53, 33.8, 27.36, 324.8, 'EPA FuelEconomy.gov', 22464);
INSERT INTO vehiculos VALUES (14, 'BMW', 'X3 sDrive30i', 2023, 'SUV', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 23.0, 29.0, 25.0, 37.01, 46.67, 40.23, 218.7, 'EPA FuelEconomy.gov', 45535);
INSERT INTO vehiculos VALUES (15, 'BMW', 'X3 xDrive30i', 2018, 'SUV', 2.0, 4, 'Automática (S8)', 2, 'Gasolina Superior', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 223.1, 'EPA FuelEconomy.gov', 39682);
INSERT INTO vehiculos VALUES (16, 'Chevrolet', 'Aveo', 2005, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 23.0, 31.0, 26.0, 37.01, 49.89, 41.84, 212.4, 'EPA FuelEconomy.gov', 20678);
INSERT INTO vehiculos VALUES (17, 'Chevrolet', 'Aveo 5', 2009, 'Compacto', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 25.0, 34.0, 28.0, 40.23, 54.72, 45.06, 197.2, 'EPA FuelEconomy.gov', 25223);
INSERT INTO vehiculos VALUES (18, 'Chevrolet', 'Colorado 2WD', 2017, 'Pick-up', 2.8, 4, 'Automática 6-vel.', 3, 'Diésel', 22.0, 30.0, 25.0, 35.41, 48.28, 40.23, 255.4, 'EPA FuelEconomy.gov', 38382);
INSERT INTO vehiculos VALUES (19, 'Chevrolet', 'Colorado 2WD', 2021, 'Pick-up', 2.8, 4, 'Automática 6-vel.', 3, 'Diésel', 20.0, 30.0, 23.0, 32.19, 48.28, 37.01, 270.3, 'EPA FuelEconomy.gov', 42811);
INSERT INTO vehiculos VALUES (20, 'Chevrolet', 'Cruze', 2018, 'Turismo', 1.4, 4, 'Automática (S6)', 1, 'Gasolina Regular', 29.0, 40.0, 33.0, 46.67, 64.37, 53.11, 165.9, 'EPA FuelEconomy.gov', 39142);
INSERT INTO vehiculos VALUES (21, 'Chevrolet', 'Cruze Eco', 2011, 'Turismo', 1.4, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 37.0, 30.0, 41.84, 59.55, 48.28, 184.1, 'EPA FuelEconomy.gov', 30987);
INSERT INTO vehiculos VALUES (22, 'Chevrolet', 'Cruze Eco', 2014, 'Turismo', 1.4, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 26.0, 37.0, 30.0, 41.84, 59.55, 48.28, 183.3, 'EPA FuelEconomy.gov', 33663);
INSERT INTO vehiculos VALUES (23, 'Chevrolet', 'Equinox FWD', 2006, 'SUV', 3.4, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 22.0, 19.0, 27.36, 35.41, 30.58, 290.6, 'EPA FuelEconomy.gov', 22358);
INSERT INTO vehiculos VALUES (24, 'Chevrolet', 'Equinox FWD', 2011, 'SUV', 2.4, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 22.0, 31.0, 26.0, 35.41, 49.89, 41.84, 212.4, 'EPA FuelEconomy.gov', 30505);
INSERT INTO vehiculos VALUES (25, 'Chevrolet', 'Equinox FWD', 2016, 'SUV', 2.4, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 22.0, 31.0, 26.0, 35.41, 49.89, 41.84, 215.6, 'EPA FuelEconomy.gov', 36491);
INSERT INTO vehiculos VALUES (26, 'Chevrolet', 'Equinox FWD', 2021, 'SUV', 1.5, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 26.0, 31.0, 28.0, 41.84, 49.89, 45.06, 197.6, 'EPA FuelEconomy.gov', 43200);
INSERT INTO vehiculos VALUES (27, 'Chevrolet', 'Equinox FWD', 2025, 'SUV', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 26.0, 28.0, 27.0, 41.84, 45.06, 43.45, 206.3, 'EPA FuelEconomy.gov', 48061);
INSERT INTO vehiculos VALUES (28, 'Chevrolet', 'Silverado 2WD', 2021, 'Pick-up', 3.0, 6, 'Automática 10-vel.', 3, 'Diésel', 23.0, 33.0, 27.0, 37.01, 53.11, 43.45, 238.0, 'EPA FuelEconomy.gov', 43091);
INSERT INTO vehiculos VALUES (29, 'Chevrolet', 'Silverado 2WD', 2024, 'Pick-up', 3.0, 6, 'Automática 10-vel.', 3, 'Diésel', 23.0, 29.0, 26.0, 37.01, 46.67, 41.84, 246.7, 'EPA FuelEconomy.gov', 46815);
INSERT INTO vehiculos VALUES (30, 'Chevrolet', 'Spark', 2014, 'Compacto', 1.2, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 37.0, 33.0, 48.28, 59.55, 53.11, 167.8, 'EPA FuelEconomy.gov', 33786);
INSERT INTO vehiculos VALUES (31, 'Chevrolet', 'Spark', 2019, 'Compacto', 1.4, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 38.0, 33.0, 48.28, 61.15, 53.11, 168.4, 'EPA FuelEconomy.gov', 40230);
INSERT INTO vehiculos VALUES (32, 'Chevrolet', 'Spark', 2022, 'Compacto', 1.4, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 38.0, 33.0, 48.28, 61.15, 53.11, 165.3, 'EPA FuelEconomy.gov', 43922);
INSERT INTO vehiculos VALUES (33, 'Chevrolet', 'Trax', 2016, 'SUV', 1.4, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 34.0, 29.0, 41.84, 54.72, 46.67, 192.6, 'EPA FuelEconomy.gov', 36493);
INSERT INTO vehiculos VALUES (34, 'Chevrolet', 'Trax', 2025, 'Turismo', 1.2, 3, 'Automática 6-vel.', 1, 'Gasolina Regular', 28.0, 32.0, 30.0, 45.06, 51.5, 48.28, 183.9, 'EPA FuelEconomy.gov', 47721);
INSERT INTO vehiculos VALUES (35, 'Chevrolet', 'Trax FWD', 2021, 'SUV', 1.4, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 31.0, 28.0, 41.84, 49.89, 45.06, 196.4, 'EPA FuelEconomy.gov', 42638);
INSERT INTO vehiculos VALUES (36, 'Ford', 'Escape 2WD', 2002, 'SUV', 3.0, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 17.0, 23.0, 19.0, 27.36, 37.01, 30.58, 290.6, 'EPA FuelEconomy.gov', 18064);
INSERT INTO vehiculos VALUES (37, 'Ford', 'Escape FWD', 2006, 'SUV', 2.3, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 23.0, 21.0, 32.19, 37.01, 33.8, 263.0, 'EPA FuelEconomy.gov', 22386);
INSERT INTO vehiculos VALUES (38, 'Ford', 'Escape FWD', 2010, 'SUV', 2.5, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 21.0, 28.0, 23.0, 33.8, 45.06, 37.01, 240.1, 'EPA FuelEconomy.gov', 29439);
INSERT INTO vehiculos VALUES (39, 'Ford', 'Escape FWD', 2015, 'SUV', 1.6, 4, 'Automática (S6)', 1, 'Gasolina Regular', 23.0, 31.0, 26.0, 37.01, 49.89, 41.84, 214.4, 'EPA FuelEconomy.gov', 35688);
INSERT INTO vehiculos VALUES (40, 'Ford', 'Escape FWD', 2020, 'SUV', 1.5, 3, 'Automática 8-vel.', 1, 'Gasolina Regular', 27.0, 33.0, 30.0, 43.45, 53.11, 48.28, 184.5, 'EPA FuelEconomy.gov', 42074);
INSERT INTO vehiculos VALUES (41, 'Ford', 'Escape FWD', 2025, 'SUV', 1.5, 3, 'Automática 8-vel.', 1, 'Gasolina Regular', 27.0, 34.0, 30.0, 43.45, 54.72, 48.28, 185.2, 'EPA FuelEconomy.gov', 48602);
INSERT INTO vehiculos VALUES (42, 'Ford', 'Explorer 2WD', 2007, 'SUV', 4.0, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 14.0, 20.0, 16.0, 22.53, 32.19, 25.75, 345.1, 'EPA FuelEconomy.gov', 23725);
INSERT INTO vehiculos VALUES (43, 'Ford', 'Explorer FWD', 2014, 'SUV', 2.0, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 20.0, 28.0, 23.0, 32.19, 45.06, 37.01, 243.0, 'EPA FuelEconomy.gov', 33719);
INSERT INTO vehiculos VALUES (44, 'Ford', 'Explorer RWD', 2020, 'SUV', 2.3, 4, 'Automática (S10)', 1, 'Gasolina Regular', 21.0, 28.0, 24.0, 33.8, 45.06, 38.62, 229.9, 'EPA FuelEconomy.gov', 41485);
INSERT INTO vehiculos VALUES (45, 'Ford', 'Explorer RWD', 2025, 'SUV', 2.3, 4, 'Automática 10-vel.', 1, 'Gasolina Regular', 20.0, 29.0, 24.0, 32.19, 46.67, 38.62, 234.3, 'EPA FuelEconomy.gov', 48283);
INSERT INTO vehiculos VALUES (46, 'Ford', 'Explorer Sport 2WD', 2002, 'SUV', 4.0, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 15.0, 20.0, 17.0, 24.14, 32.19, 27.36, 324.8, 'EPA FuelEconomy.gov', 18070);
INSERT INTO vehiculos VALUES (47, 'Ford', 'F150 Pickup 2WD', 2002, 'Pick-up', 4.2, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 14.0, 19.0, 16.0, 22.53, 30.58, 25.75, 345.1, 'EPA FuelEconomy.gov', 17896);
INSERT INTO vehiculos VALUES (48, 'Ford', 'F150 Pickup 2WD', 2008, 'Pick-up', 4.2, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 14.0, 19.0, 16.0, 22.53, 30.58, 25.75, 345.1, 'EPA FuelEconomy.gov', 24943);
INSERT INTO vehiculos VALUES (49, 'Ford', 'F150 Pickup 2WD', 2015, 'Pick-up', 2.7, 6, 'Automática (S6)', 1, 'Gasolina Regular', 19.0, 26.0, 22.0, 30.58, 41.84, 35.41, 254.1, 'EPA FuelEconomy.gov', 35918);
INSERT INTO vehiculos VALUES (50, 'Ford', 'F150 Pickup 2WD', 2021, 'Pick-up', 2.7, 6, 'Automática (S10)', 1, 'Gasolina Regular', 20.0, 26.0, 22.0, 32.19, 41.84, 35.41, 252.3, 'EPA FuelEconomy.gov', 43458);
INSERT INTO vehiculos VALUES (51, 'Ford', 'F150 Pickup 2WD', 2025, 'Pick-up', 2.7, 6, 'Automática (S10)', 1, 'Gasolina Regular', 19.0, 25.0, 21.0, 30.58, 40.23, 33.8, 264.1, 'EPA FuelEconomy.gov', 48885);
INSERT INTO vehiculos VALUES (52, 'Ford', 'Fiesta FWD', 2015, 'Compacto', 1.6, 4, 'Automática (AM6)', 1, 'Gasolina Regular', 27.0, 36.0, 30.0, 43.45, 57.94, 48.28, 182.7, 'EPA FuelEconomy.gov', 35180);
INSERT INTO vehiculos VALUES (53, 'Ford', 'Fiesta FWD', 2018, 'Compacto', 1.6, 4, 'Automática (AM-S6)', 1, 'Gasolina Regular', 27.0, 37.0, 31.0, 43.45, 59.55, 49.89, 177.7, 'EPA FuelEconomy.gov', 39789);
INSERT INTO vehiculos VALUES (54, 'Ford', 'Fiesta SFE', 2011, 'Compacto', 1.6, 4, 'Automática (AM6)', 1, 'Gasolina Regular', 29.0, 38.0, 33.0, 46.67, 61.15, 53.11, 167.3, 'EPA FuelEconomy.gov', 30037);
INSERT INTO vehiculos VALUES (55, 'Ford', 'Focus', 2001, 'Turismo', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 22.0, 30.0, 25.0, 35.41, 48.28, 40.23, 220.9, 'EPA FuelEconomy.gov', 16629);
INSERT INTO vehiculos VALUES (56, 'Ford', 'Focus', 2006, 'Turismo', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 220.9, 'EPA FuelEconomy.gov', 21807);
INSERT INTO vehiculos VALUES (57, 'Ford', 'Focus FWD', 2017, 'Turismo', 1.0, 3, 'Automática (S6)', 1, 'Gasolina Regular', 27.0, 38.0, 31.0, 43.45, 61.15, 49.89, 176.5, 'EPA FuelEconomy.gov', 38469);
INSERT INTO vehiculos VALUES (58, 'Ford', 'Focus SFE FWD', 2012, 'Turismo', 2.0, 4, 'Automática (AM6)', 1, 'Gasolina Regular', 28.0, 39.0, 32.0, 45.06, 62.76, 51.5, 172.6, 'EPA FuelEconomy.gov', 31185);
INSERT INTO vehiculos VALUES (59, 'Ford', 'Ranger 2WD', 2011, 'Pick-up', 2.3, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 19.0, 23.0, 20.0, 30.58, 37.01, 32.19, 276.1, 'EPA FuelEconomy.gov', 30705);
INSERT INTO vehiculos VALUES (60, 'Ford', 'Ranger 2WD', 2019, 'Pick-up', 2.3, 4, 'Automática (S10)', 1, 'Gasolina Regular', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 240.5, 'EPA FuelEconomy.gov', 41168);
INSERT INTO vehiculos VALUES (61, 'Ford', 'Ranger 2WD', 2024, 'Pick-up', 2.3, 4, 'Automática (S10)', 1, 'Gasolina Regular', 21.0, 25.0, 22.0, 33.8, 40.23, 35.41, 249.8, 'EPA FuelEconomy.gov', 47368);
INSERT INTO vehiculos VALUES (62, 'Ford', 'Ranger Pickup 2WD', 2001, 'Pick-up', 2.3, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 18.0, 23.0, 20.0, 28.97, 37.01, 32.19, 276.1, 'EPA FuelEconomy.gov', 16962);
INSERT INTO vehiculos VALUES (63, 'Ford', 'Ranger Pickup 2WD', 2006, 'Pick-up', 2.3, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 19.0, 24.0, 21.0, 30.58, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 22193);
INSERT INTO vehiculos VALUES (64, 'Honda', 'Accord', 2001, 'Turismo', 2.3, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 27.0, 23.0, 32.19, 43.45, 37.01, 240.1, 'EPA FuelEconomy.gov', 16764);
INSERT INTO vehiculos VALUES (65, 'Honda', 'Accord', 2006, 'Turismo', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 21.0, 31.0, 25.0, 33.8, 49.89, 40.23, 220.9, 'EPA FuelEconomy.gov', 21960);
INSERT INTO vehiculos VALUES (66, 'Honda', 'Accord', 2018, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 38.0, 33.0, 48.28, 61.15, 53.11, 165.3, 'EPA FuelEconomy.gov', 39595);
INSERT INTO vehiculos VALUES (67, 'Honda', 'Accord', 2024, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 29.0, 37.0, 32.0, 46.67, 59.55, 51.5, 172.1, 'EPA FuelEconomy.gov', 47103);
INSERT INTO vehiculos VALUES (68, 'Honda', 'Accord Coupe', 2012, 'Turismo', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 22.0, 32.0, 26.0, 35.41, 51.5, 41.84, 212.4, 'EPA FuelEconomy.gov', 31682);
INSERT INTO vehiculos VALUES (69, 'Honda', 'CR-V 2WD', 2001, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 23.0, 21.0, 32.19, 37.01, 33.8, 263.0, 'EPA FuelEconomy.gov', 17135);
INSERT INTO vehiculos VALUES (70, 'Honda', 'CR-V 2WD', 2005, 'SUV', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 20.0, 26.0, 23.0, 32.19, 41.84, 37.01, 240.1, 'EPA FuelEconomy.gov', 21298);
INSERT INTO vehiculos VALUES (71, 'Honda', 'CR-V 2WD', 2008, 'SUV', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 20.0, 27.0, 23.0, 32.19, 43.45, 37.01, 240.1, 'EPA FuelEconomy.gov', 24981);
INSERT INTO vehiculos VALUES (72, 'Honda', 'CR-V 2WD', 2013, 'SUV', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 23.0, 30.0, 26.0, 37.01, 48.28, 41.84, 215.0, 'EPA FuelEconomy.gov', 33227);
INSERT INTO vehiculos VALUES (73, 'Honda', 'CR-V FWD', 2018, 'SUV', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 34.0, 30.0, 45.06, 54.72, 48.28, 181.4, 'EPA FuelEconomy.gov', 39625);
INSERT INTO vehiculos VALUES (74, 'Honda', 'CR-V FWD', 2022, 'SUV', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 34.0, 30.0, 45.06, 54.72, 48.28, 182.7, 'EPA FuelEconomy.gov', 44432);
INSERT INTO vehiculos VALUES (75, 'Honda', 'CR-V FWD', 2025, 'SUV', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 34.0, 30.0, 45.06, 54.72, 48.28, 180.2, 'EPA FuelEconomy.gov', 47949);
INSERT INTO vehiculos VALUES (76, 'Honda', 'Civic', 2004, 'Turismo', 1.7, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 29.0, 36.0, 32.0, 46.67, 57.94, 51.5, 172.6, 'EPA FuelEconomy.gov', 19581);
INSERT INTO vehiculos VALUES (77, 'Honda', 'Civic', 2008, 'Compacto', 1.8, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 25.0, 36.0, 29.0, 40.23, 57.94, 46.67, 190.4, 'EPA FuelEconomy.gov', 25082);
INSERT INTO vehiculos VALUES (78, 'Honda', 'Civic 4Dr', 2017, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 32.0, 42.0, 36.0, 51.5, 67.59, 57.94, 154.1, 'EPA FuelEconomy.gov', 38249);
INSERT INTO vehiculos VALUES (79, 'Honda', 'Civic 4Dr', 2021, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 32.0, 42.0, 36.0, 51.5, 67.59, 57.94, 154.1, 'EPA FuelEconomy.gov', 43356);
INSERT INTO vehiculos VALUES (80, 'Honda', 'Civic 4Dr', 2023, 'Turismo', 1.5, 4, 'Manual 6-vel.', 2, 'Gasolina Superior', 27.0, 37.0, 31.0, 43.45, 59.55, 49.89, 177.1, 'EPA FuelEconomy.gov', 46053);
INSERT INTO vehiculos VALUES (81, 'Honda', 'Civic 4Dr', 2025, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 50.0, 47.0, 49.0, 80.47, 75.64, 78.86, 112.5, 'EPA FuelEconomy.gov', 48018);
INSERT INTO vehiculos VALUES (82, 'Honda', 'Civic 5Dr', 2019, 'Turismo', 1.5, 4, 'Automática (AV-S7)', 2, 'Gasolina Superior', 30.0, 36.0, 32.0, 48.28, 57.94, 51.5, 170.3, 'EPA FuelEconomy.gov', 41096);
INSERT INTO vehiculos VALUES (83, 'Honda', 'Civic HF', 2012, 'Turismo', 1.8, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 28.0, 39.0, 32.0, 45.06, 62.76, 51.5, 172.6, 'EPA FuelEconomy.gov', 31189);
INSERT INTO vehiculos VALUES (84, 'Honda', 'Civic HX', 2000, 'Compacto', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 29.0, 35.0, 31.0, 46.67, 56.33, 49.89, 178.1, 'EPA FuelEconomy.gov', 15677);
INSERT INTO vehiculos VALUES (85, 'Honda', 'Fit', 2007, 'Turismo', 1.5, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 27.0, 35.0, 30.0, 43.45, 56.33, 48.28, 184.1, 'EPA FuelEconomy.gov', 22860);
INSERT INTO vehiculos VALUES (86, 'Honda', 'Fit', 2011, 'Turismo', 1.5, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 28.0, 35.0, 31.0, 45.06, 56.33, 49.89, 178.1, 'EPA FuelEconomy.gov', 31079);
INSERT INTO vehiculos VALUES (87, 'Honda', 'Fit', 2015, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 33.0, 40.0, 36.0, 53.11, 64.37, 57.94, 155.3, 'EPA FuelEconomy.gov', 34855);
INSERT INTO vehiculos VALUES (88, 'Honda', 'Fit', 2020, 'Turismo', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 33.0, 40.0, 36.0, 53.11, 64.37, 57.94, 152.9, 'EPA FuelEconomy.gov', 42394);
INSERT INTO vehiculos VALUES (89, 'Honda', 'HR-V 2WD', 2016, 'SUV', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 34.0, 31.0, 45.06, 54.72, 49.89, 180.2, 'EPA FuelEconomy.gov', 35999);
INSERT INTO vehiculos VALUES (90, 'Honda', 'HR-V FWD', 2020, 'Turismo', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 34.0, 30.0, 45.06, 54.72, 48.28, 181.4, 'EPA FuelEconomy.gov', 42201);
INSERT INTO vehiculos VALUES (91, 'Honda', 'HR-V FWD', 2024, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 26.0, 32.0, 28.0, 41.84, 51.5, 45.06, 192.0, 'EPA FuelEconomy.gov', 46588);
INSERT INTO vehiculos VALUES (92, 'Honda', 'Pilot 2WD', 2009, 'SUV', 3.5, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 23.0, 19.0, 27.36, 37.01, 30.58, 290.6, 'EPA FuelEconomy.gov', 25630);
INSERT INTO vehiculos VALUES (93, 'Honda', 'Pilot 2WD', 2014, 'SUV', 3.5, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 18.0, 25.0, 20.0, 28.97, 40.23, 32.19, 269.1, 'EPA FuelEconomy.gov', 34373);
INSERT INTO vehiculos VALUES (94, 'Honda', 'Pilot 4WD', 2004, 'SUV', 3.5, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 15.0, 21.0, 17.0, 24.14, 33.8, 27.36, 324.8, 'EPA FuelEconomy.gov', 20299);
INSERT INTO vehiculos VALUES (95, 'Honda', 'Pilot FWD', 2020, 'SUV', 3.5, 6, 'Automática (S9)', 1, 'Gasolina Regular', 20.0, 27.0, 23.0, 32.19, 43.45, 37.01, 241.1, 'EPA FuelEconomy.gov', 41754);
INSERT INTO vehiculos VALUES (96, 'Honda', 'Pilot FWD', 2025, 'SUV', 3.5, 6, 'Automática (S10)', 1, 'Gasolina Regular', 19.0, 27.0, 22.0, 30.58, 43.45, 35.41, 249.8, 'EPA FuelEconomy.gov', 47728);
INSERT INTO vehiculos VALUES (97, 'Hyundai', 'Accent', 2006, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 25.0, 33.0, 28.0, 40.23, 53.11, 45.06, 197.2, 'EPA FuelEconomy.gov', 21810);
INSERT INTO vehiculos VALUES (98, 'Hyundai', 'Accent', 2012, 'Turismo', 1.6, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 28.0, 37.0, 31.0, 45.06, 59.55, 49.89, 178.1, 'EPA FuelEconomy.gov', 31191);
INSERT INTO vehiculos VALUES (99, 'Hyundai', 'Accent', 2017, 'Turismo', 1.6, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 36.0, 30.0, 41.84, 57.94, 48.28, 183.3, 'EPA FuelEconomy.gov', 37479);
INSERT INTO vehiculos VALUES (100, 'Hyundai', 'Accent', 2022, 'Turismo', 1.6, 4, 'Automática (AV-S1)', 1, 'Gasolina Regular', 33.0, 41.0, 36.0, 53.11, 65.98, 57.94, 154.1, 'EPA FuelEconomy.gov', 44117);
INSERT INTO vehiculos VALUES (101, 'Hyundai', 'Atos Prime 1.1L', 2005, 'Compacto', 1.1, 4, 'Manual 5 vel.', 1, 'Gasolina Regular', 28.6, 35.4, 31.6, 46.0, 57.0, 50.8, 175.0, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (102, 'Hyundai', 'Elantra', 2001, 'Turismo', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 30.0, 25.0, 33.8, 48.28, 40.23, 220.9, 'EPA FuelEconomy.gov', 16641);
INSERT INTO vehiculos VALUES (103, 'Hyundai', 'Elantra', 2006, 'Turismo', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 29.0, 24.0, 33.8, 46.67, 38.62, 230.1, 'EPA FuelEconomy.gov', 21964);
INSERT INTO vehiculos VALUES (104, 'Hyundai', 'Elantra', 2012, 'Turismo', 1.8, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 28.0, 38.0, 32.0, 45.06, 61.15, 51.5, 172.6, 'EPA FuelEconomy.gov', 31216);
INSERT INTO vehiculos VALUES (105, 'Hyundai', 'Elantra', 2016, 'Turismo', 1.8, 4, 'Automática (S6)', 1, 'Gasolina Regular', 28.0, 37.0, 31.0, 45.06, 59.55, 49.89, 175.2, 'EPA FuelEconomy.gov', 36096);
INSERT INTO vehiculos VALUES (106, 'Hyundai', 'Elantra', 2020, 'Turismo', 1.4, 4, 'Automática (AM7)', 1, 'Gasolina Regular', 33.0, 41.0, 36.0, 53.11, 65.98, 57.94, 155.3, 'EPA FuelEconomy.gov', 41406);
INSERT INTO vehiculos VALUES (107, 'Hyundai', 'Elantra', 2024, 'Turismo', 1.6, 4, 'Automática (AM-S7)', 1, 'Gasolina Regular', 28.0, 35.0, 31.0, 45.06, 56.33, 49.89, 179.0, 'EPA FuelEconomy.gov', 47570);
INSERT INTO vehiculos VALUES (108, 'Hyundai', 'Elantra', 2026, 'Turismo', 1.6, 4, 'Automática (AM-S7)', 1, 'Gasolina Regular', 28.0, 35.0, 31.0, 45.06, 56.33, 49.89, 179.0, 'EPA FuelEconomy.gov', 49815);
INSERT INTO vehiculos VALUES (109, 'Hyundai', 'Grand i10 1.2L', 2019, 'Compacto', 1.2, 4, 'Manual 5 vel.', 1, 'Gasolina Regular', 30.4, 37.9, 33.6, 49.0, 61.0, 54.0, 164.6, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (110, 'Hyundai', 'Grand i10 1.2L', 2024, 'Compacto', 1.2, 4, 'Automática 4 vel.', 1, 'Gasolina Regular', 29.5, 36.4, 32.3, 47.5, 58.5, 52.0, 171.0, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (111, 'Hyundai', 'Kona FWD', 2019, 'SUV', 1.6, 4, 'Automática (AM7)', 1, 'Gasolina Regular', 28.0, 32.0, 30.0, 45.06, 51.5, 48.28, 188.3, 'EPA FuelEconomy.gov', 40271);
INSERT INTO vehiculos VALUES (112, 'Hyundai', 'Kona FWD', 2024, 'SUV', 1.6, 4, 'Automática (S8)', 1, 'Gasolina Regular', 26.0, 32.0, 28.0, 41.84, 51.5, 45.06, 193.9, 'EPA FuelEconomy.gov', 46696);
INSERT INTO vehiculos VALUES (113, 'Hyundai', 'Santa Fe 2WD', 2002, 'SUV', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 17.0, 24.0, 20.0, 27.36, 38.62, 32.19, 276.1, 'EPA FuelEconomy.gov', 18082);
INSERT INTO vehiculos VALUES (114, 'Hyundai', 'Santa Fe 2WD', 2007, 'SUV', 2.7, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 18.0, 24.0, 21.0, 28.97, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 22965);
INSERT INTO vehiculos VALUES (115, 'Hyundai', 'Santa Fe FWD', 2019, 'SUV', 2.0, 4, 'Automática (S8)', 1, 'Gasolina Regular', 20.0, 25.0, 22.0, 32.19, 40.23, 35.41, 253.5, 'EPA FuelEconomy.gov', 40401);
INSERT INTO vehiculos VALUES (116, 'Hyundai', 'Santa Fe FWD', 2024, 'SUV', 2.5, 4, 'Automática (AM-S8)', 1, 'Gasolina Regular', 20.0, 29.0, 24.0, 32.19, 46.67, 38.62, 234.3, 'EPA FuelEconomy.gov', 47629);
INSERT INTO vehiculos VALUES (117, 'Hyundai', 'Santa Fe Sport 2WD', 2014, 'SUV', 2.0, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 19.0, 26.0, 22.0, 30.58, 41.84, 35.41, 250.4, 'EPA FuelEconomy.gov', 34445);
INSERT INTO vehiculos VALUES (118, 'Hyundai', 'Sonata', 2003, 'Turismo', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 28.0, 22.0, 30.58, 45.06, 35.41, 251.0, 'EPA FuelEconomy.gov', 18659);
INSERT INTO vehiculos VALUES (119, 'Hyundai', 'Sonata', 2008, 'Turismo', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 30.0, 24.0, 33.8, 48.28, 38.62, 230.1, 'EPA FuelEconomy.gov', 24056);
INSERT INTO vehiculos VALUES (120, 'Hyundai', 'Sonata', 2015, 'Turismo', 1.6, 4, 'Automática (AM7)', 1, 'Gasolina Regular', 28.0, 36.0, 31.0, 45.06, 57.94, 49.89, 177.7, 'EPA FuelEconomy.gov', 35563);
INSERT INTO vehiculos VALUES (121, 'Hyundai', 'Sonata', 2020, 'Turismo', 1.6, 4, 'Automática (S8)', 1, 'Gasolina Regular', 27.0, 36.0, 31.0, 43.45, 57.94, 49.89, 180.8, 'EPA FuelEconomy.gov', 42246);
INSERT INTO vehiculos VALUES (122, 'Hyundai', 'Sonata FWD', 2024, 'Turismo', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 25.0, 36.0, 29.0, 40.23, 57.94, 46.67, 189.5, 'EPA FuelEconomy.gov', 47357);
INSERT INTO vehiculos VALUES (123, 'Hyundai', 'Tucson 2WD', 2005, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 25.0, 22.0, 30.58, 40.23, 35.41, 251.0, 'EPA FuelEconomy.gov', 21303);
INSERT INTO vehiculos VALUES (124, 'Hyundai', 'Tucson 2WD', 2009, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 25.0, 22.0, 32.19, 40.23, 35.41, 251.0, 'EPA FuelEconomy.gov', 25327);
INSERT INTO vehiculos VALUES (125, 'Hyundai', 'Tucson 2WD', 2012, 'SUV', 2.0, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 220.9, 'EPA FuelEconomy.gov', 31286);
INSERT INTO vehiculos VALUES (126, 'Hyundai', 'Tucson Eco FWD', 2017, 'SUV', 1.6, 4, 'Automática (AM7)', 1, 'Gasolina Regular', 26.0, 32.0, 28.0, 41.84, 51.5, 45.06, 197.0, 'EPA FuelEconomy.gov', 37543);
INSERT INTO vehiculos VALUES (127, 'Hyundai', 'Tucson FWD', 2022, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 195.1, 'EPA FuelEconomy.gov', 43704);
INSERT INTO vehiculos VALUES (128, 'Hyundai', 'Tucson FWD', 2025, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 25.0, 33.0, 28.0, 40.23, 53.11, 45.06, 200.1, 'EPA FuelEconomy.gov', 47789);
INSERT INTO vehiculos VALUES (129, 'Hyundai', 'Venue', 2020, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 34.0, 32.0, 48.28, 54.72, 51.5, 176.5, 'EPA FuelEconomy.gov', 42095);
INSERT INTO vehiculos VALUES (130, 'Hyundai', 'Venue', 2024, 'SUV', 1.6, 4, 'Automática (AV-S1)', 1, 'Gasolina Regular', 29.0, 33.0, 31.0, 46.67, 53.11, 49.89, 180.8, 'EPA FuelEconomy.gov', 46864);
INSERT INTO vehiculos VALUES (131, 'Isuzu', 'D-Max 3.0D 4x4', 2006, 'Pick-up', 3.0, 4, 'Manual 5 vel.', 3, 'Diésel', 16.8, 21.4, 18.8, 27.0, 34.5, 30.2, 337.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (132, 'Isuzu', 'D-Max 3.0D 4x4', 2019, 'Pick-up', 3.0, 4, 'Manual 6 vel.', 3, 'Diésel', 18.0, 23.3, 20.2, 29.0, 37.5, 32.5, 313.2, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (133, 'Isuzu', 'D-Max 3.0D 4x4', 2024, 'Pick-up', 3.0, 4, 'Automática 6 vel.', 3, 'Diésel', 17.7, 22.9, 19.9, 28.5, 36.8, 32.0, 318.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (134, 'Jeep', 'Compass 2WD', 2008, 'SUV', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 23.0, 27.0, 24.0, 37.01, 43.45, 38.62, 230.1, 'EPA FuelEconomy.gov', 24990);
INSERT INTO vehiculos VALUES (135, 'Jeep', 'Compass 4WD', 2023, 'SUV', 2.0, 4, 'Automática 8-vel.', 1, 'Gasolina Regular', 24.0, 32.0, 27.0, 38.62, 51.5, 43.45, 205.1, 'EPA FuelEconomy.gov', 46390);
INSERT INTO vehiculos VALUES (136, 'Jeep', 'Compass FWD', 2018, 'SUV', 2.4, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 22.0, 31.0, 25.0, 35.41, 49.89, 40.23, 217.5, 'EPA FuelEconomy.gov', 38894);
INSERT INTO vehiculos VALUES (137, 'Jeep', 'Grand Cherokee 2WD', 2002, 'SUV', 4.0, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 14.0, 19.0, 16.0, 22.53, 30.58, 25.75, 345.1, 'EPA FuelEconomy.gov', 18095);
INSERT INTO vehiculos VALUES (138, 'Jeep', 'Grand Cherokee 2WD', 2007, 'SUV', 3.0, 6, 'Automática 5-vel.', 3, 'Diésel', 18.0, 23.0, 20.0, 28.97, 37.01, 32.19, 316.3, 'EPA FuelEconomy.gov', 23899);
INSERT INTO vehiculos VALUES (139, 'Jeep', 'Grand Cherokee 2WD', 2008, 'SUV', 3.0, 6, 'Automática 5-vel.', 3, 'Diésel', 18.0, 23.0, 20.0, 28.97, 37.01, 32.19, 316.3, 'EPA FuelEconomy.gov', 24613);
INSERT INTO vehiculos VALUES (140, 'Jeep', 'Grand Cherokee 2WD', 2016, 'SUV', 3.0, 6, 'Automática 8-vel.', 3, 'Diésel', 22.0, 30.0, 25.0, 35.41, 48.28, 40.23, 253.5, 'EPA FuelEconomy.gov', 37208);
INSERT INTO vehiculos VALUES (141, 'Jeep', 'Grand Cherokee 4WD', 2019, 'SUV', 3.0, 6, 'Automática 8-vel.', 3, 'Diésel', 21.0, 28.0, 24.0, 33.8, 45.06, 38.62, 268.4, 'EPA FuelEconomy.gov', 41435);
INSERT INTO vehiculos VALUES (142, 'Jeep', 'Wrangler 2WD', 2008, 'SUV', 3.8, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 15.0, 20.0, 17.0, 24.14, 32.19, 27.36, 324.8, 'EPA FuelEconomy.gov', 24617);
INSERT INTO vehiculos VALUES (143, 'Jeep', 'Wrangler 2dr 4WD', 2021, 'SUV', 2.0, 4, 'Automática 8-vel.', 1, 'Gasolina Regular', 22.0, 24.0, 23.0, 35.41, 38.62, 37.01, 241.1, 'EPA FuelEconomy.gov', 42907);
INSERT INTO vehiculos VALUES (144, 'Jeep', 'Wrangler 4WD', 2002, 'SUV', 2.5, 4, 'Automática 3-vel.', 1, 'Gasolina Regular', 14.0, 17.0, 16.0, 22.53, 27.36, 25.75, 345.1, 'EPA FuelEconomy.gov', 18201);
INSERT INTO vehiculos VALUES (145, 'Jeep', 'Wrangler 4WD', 2015, 'SUV', 3.6, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 21.0, 18.0, 27.36, 33.8, 28.97, 298.9, 'EPA FuelEconomy.gov', 35393);
INSERT INTO vehiculos VALUES (146, 'Jeep', 'Wrangler 4dr 4WD', 2024, 'SUV', 2.0, 4, 'Automática 8-vel.', 1, 'Gasolina Regular', 20.0, 22.0, 21.0, 32.19, 35.41, 33.8, 264.7, 'EPA FuelEconomy.gov', 46726);
INSERT INTO vehiculos VALUES (147, 'Kia', 'Forte', 2010, 'Turismo', 2.0, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 27.0, 36.0, 30.0, 43.45, 57.94, 48.28, 184.1, 'EPA FuelEconomy.gov', 26367);
INSERT INTO vehiculos VALUES (148, 'Kia', 'Forte', 2024, 'Turismo', 1.6, 4, 'Automática (AM-S7)', 1, 'Gasolina Regular', 27.0, 35.0, 30.0, 43.45, 56.33, 48.28, 183.9, 'EPA FuelEconomy.gov', 47078);
INSERT INTO vehiculos VALUES (149, 'Kia', 'Forte FE', 2019, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 31.0, 41.0, 35.0, 49.89, 65.98, 56.33, 159.1, 'EPA FuelEconomy.gov', 40489);
INSERT INTO vehiculos VALUES (150, 'Kia', 'Forte Koup', 2014, 'Turismo', 1.6, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 219.3, 'EPA FuelEconomy.gov', 34592);
INSERT INTO vehiculos VALUES (151, 'Kia', 'Picanto 1.1L', 2007, 'Compacto', 1.1, 4, 'Manual 5 vel.', 1, 'Gasolina Regular', 29.2, 36.0, 32.2, 47.0, 58.0, 51.8, 171.6, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (152, 'Kia', 'Picanto 1.2L', 2018, 'Compacto', 1.2, 4, 'Manual 5 vel.', 1, 'Gasolina Regular', 31.1, 38.5, 34.2, 50.0, 62.0, 55.0, 161.6, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (153, 'Kia', 'Picanto 1.2L', 2024, 'Compacto', 1.2, 4, 'Automática 4 vel.', 1, 'Gasolina Regular', 29.8, 36.7, 32.9, 48.0, 59.0, 53.0, 167.7, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (154, 'Kia', 'Rio', 2002, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 22.0, 27.0, 24.0, 35.41, 43.45, 38.62, 230.1, 'EPA FuelEconomy.gov', 17572);
INSERT INTO vehiculos VALUES (155, 'Kia', 'Rio', 2007, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 25.0, 35.0, 29.0, 40.23, 56.33, 46.67, 190.4, 'EPA FuelEconomy.gov', 23534);
INSERT INTO vehiculos VALUES (156, 'Kia', 'Rio', 2018, 'Turismo', 1.6, 4, 'Automática (S6)', 1, 'Gasolina Regular', 28.0, 37.0, 32.0, 45.06, 59.55, 51.5, 174.0, 'EPA FuelEconomy.gov', 39330);
INSERT INTO vehiculos VALUES (157, 'Kia', 'Rio', 2023, 'Turismo', 1.6, 4, 'Automática (AV-S1)', 1, 'Gasolina Regular', 32.0, 41.0, 36.0, 51.5, 65.98, 57.94, 155.3, 'EPA FuelEconomy.gov', 45652);
INSERT INTO vehiculos VALUES (158, 'Kia', 'Rio Eco', 2013, 'Turismo', 1.6, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 30.0, 36.0, 32.0, 48.28, 57.94, 51.5, 173.4, 'EPA FuelEconomy.gov', 32251);
INSERT INTO vehiculos VALUES (159, 'Kia', 'Seltos FWD', 2021, 'SUV', 2.0, 4, 'Automática (AV-S8)', 1, 'Gasolina Regular', 29.0, 34.0, 31.0, 46.67, 54.72, 49.89, 177.1, 'EPA FuelEconomy.gov', 42428);
INSERT INTO vehiculos VALUES (160, 'Kia', 'Seltos FWD', 2025, 'SUV', 2.0, 4, 'Automática (AV-S8)', 1, 'Gasolina Regular', 28.0, 34.0, 31.0, 45.06, 54.72, 49.89, 179.0, 'EPA FuelEconomy.gov', 47954);
INSERT INTO vehiculos VALUES (161, 'Kia', 'Sorento 2WD', 2004, 'SUV', 3.5, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 14.0, 18.0, 16.0, 22.53, 28.97, 25.75, 345.1, 'EPA FuelEconomy.gov', 20204);
INSERT INTO vehiculos VALUES (162, 'Kia', 'Sorento 2WD', 2009, 'SUV', 3.3, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 16.0, 22.0, 18.0, 25.75, 35.41, 28.97, 306.8, 'EPA FuelEconomy.gov', 25332);
INSERT INTO vehiculos VALUES (163, 'Kia', 'Sorento FWD', 2015, 'SUV', 2.4, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 20.0, 27.0, 23.0, 32.19, 43.45, 37.01, 242.3, 'EPA FuelEconomy.gov', 34678);
INSERT INTO vehiculos VALUES (164, 'Kia', 'Sorento FWD', 2020, 'SUV', 2.4, 4, 'Automática (S6)', 1, 'Gasolina Regular', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 225.6, 'EPA FuelEconomy.gov', 41601);
INSERT INTO vehiculos VALUES (165, 'Kia', 'Sorento FWD', 2025, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 23.0, 31.0, 26.0, 37.01, 49.89, 41.84, 210.6, 'EPA FuelEconomy.gov', 48068);
INSERT INTO vehiculos VALUES (166, 'Kia', 'Soul', 2010, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 26.0, 31.0, 28.0, 41.84, 49.89, 45.06, 197.2, 'EPA FuelEconomy.gov', 26438);
INSERT INTO vehiculos VALUES (167, 'Kia', 'Soul', 2015, 'Turismo', 1.6, 4, 'Automática (S6)', 1, 'Gasolina Regular', 24.0, 30.0, 26.0, 38.62, 48.28, 41.84, 208.2, 'EPA FuelEconomy.gov', 35233);
INSERT INTO vehiculos VALUES (168, 'Kia', 'Soul', 2020, 'Turismo', 1.6, 4, 'Automática (AM-S7)', 1, 'Gasolina Regular', 27.0, 32.0, 29.0, 43.45, 51.5, 46.67, 192.0, 'EPA FuelEconomy.gov', 41223);
INSERT INTO vehiculos VALUES (169, 'Kia', 'Soul Eco dynamics', 2024, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 29.0, 35.0, 31.0, 46.67, 56.33, 49.89, 178.3, 'EPA FuelEconomy.gov', 46808);
INSERT INTO vehiculos VALUES (170, 'Kia', 'Sportage 2WD', 2001, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 16.0, 20.0, 18.0, 25.75, 32.19, 28.97, 306.8, 'EPA FuelEconomy.gov', 17154);
INSERT INTO vehiculos VALUES (171, 'Kia', 'Sportage 2WD', 2007, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 25.0, 21.0, 30.58, 40.23, 33.8, 263.0, 'EPA FuelEconomy.gov', 23748);
INSERT INTO vehiculos VALUES (172, 'Kia', 'Sportage 2WD', 2013, 'SUV', 2.0, 4, 'Automática 6-vel.', 1, 'Gasolina Regular', 21.0, 28.0, 24.0, 33.8, 45.06, 38.62, 236.1, 'EPA FuelEconomy.gov', 32456);
INSERT INTO vehiculos VALUES (173, 'Kia', 'Sportage FWD', 2018, 'SUV', 2.0, 4, 'Automática (S6)', 1, 'Gasolina Regular', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 243.6, 'EPA FuelEconomy.gov', 38722);
INSERT INTO vehiculos VALUES (174, 'Kia', 'Sportage FWD', 2023, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 25.0, 32.0, 28.0, 40.23, 51.5, 45.06, 200.1, 'EPA FuelEconomy.gov', 45101);
INSERT INTO vehiculos VALUES (175, 'Kia', 'Sportage FWD', 2026, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 25.0, 33.0, 28.0, 40.23, 53.11, 45.06, 197.0, 'EPA FuelEconomy.gov', 49455);
INSERT INTO vehiculos VALUES (176, 'Lexus', 'NX 300', 2019, 'SUV', 2.0, 4, 'Automática (S6)', 2, 'Gasolina Superior', 22.0, 28.0, 25.0, 35.41, 45.06, 40.23, 223.1, 'EPA FuelEconomy.gov', 40272);
INSERT INTO vehiculos VALUES (177, 'Lexus', 'NX 350 AWD', 2024, 'SUV', 2.4, 4, 'Automática (S8)', 2, 'Gasolina Superior', 21.0, 28.0, 24.0, 33.8, 45.06, 38.62, 229.9, 'EPA FuelEconomy.gov', 46538);
INSERT INTO vehiculos VALUES (178, 'Mazda', '3', 2005, 'Turismo', 2.0, 4, 'Automática (S4)', 1, 'Gasolina Regular', 23.0, 31.0, 26.0, 37.01, 49.89, 41.84, 212.4, 'EPA FuelEconomy.gov', 20733);
INSERT INTO vehiculos VALUES (179, 'Mazda', '3', 2009, 'Turismo', 2.0, 4, 'Automática (S4)', 1, 'Gasolina Regular', 22.0, 30.0, 25.0, 35.41, 48.28, 40.23, 220.9, 'EPA FuelEconomy.gov', 25439);
INSERT INTO vehiculos VALUES (180, 'Mazda', '3 4-Door', 2017, 'Turismo', 2.0, 4, 'Automática (S6)', 1, 'Gasolina Regular', 28.0, 37.0, 32.0, 45.06, 59.55, 51.5, 174.6, 'EPA FuelEconomy.gov', 38311);
INSERT INTO vehiculos VALUES (181, 'Mazda', '3 4-Door 2WD', 2022, 'Turismo', 2.0, 4, 'Automática (S6)', 1, 'Gasolina Regular', 28.0, 36.0, 31.0, 45.06, 57.94, 49.89, 178.3, 'EPA FuelEconomy.gov', 45028);
INSERT INTO vehiculos VALUES (182, 'Mazda', '3 4-Door 2WD', 2025, 'Turismo', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 27.0, 37.0, 31.0, 43.45, 59.55, 49.89, 178.3, 'EPA FuelEconomy.gov', 47989);
INSERT INTO vehiculos VALUES (183, 'Mazda', '3 DI 4-Door', 2012, 'Turismo', 2.0, 4, 'Automática (S6)', 1, 'Gasolina Regular', 28.0, 39.0, 32.0, 45.06, 62.76, 51.5, 172.6, 'EPA FuelEconomy.gov', 32057);
INSERT INTO vehiculos VALUES (184, 'Mazda', 'CX-30 2WD', 2021, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 25.0, 33.0, 28.0, 40.23, 53.11, 45.06, 194.5, 'EPA FuelEconomy.gov', 42852);
INSERT INTO vehiculos VALUES (185, 'Mazda', 'CX-30 4WD', 2025, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 192.0, 'EPA FuelEconomy.gov', 48612);
INSERT INTO vehiculos VALUES (186, 'Mazda', 'CX-5 2WD', 2013, 'SUV', 2.0, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 32.0, 28.0, 41.84, 51.5, 45.06, 193.2, 'EPA FuelEconomy.gov', 32224);
INSERT INTO vehiculos VALUES (187, 'Mazda', 'CX-5 2WD', 2017, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 24.0, 31.0, 27.0, 38.62, 49.89, 43.45, 203.8, 'EPA FuelEconomy.gov', 38566);
INSERT INTO vehiculos VALUES (188, 'Mazda', 'CX-5 2WD', 2020, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 25.0, 31.0, 28.0, 40.23, 49.89, 45.06, 200.1, 'EPA FuelEconomy.gov', 42344);
INSERT INTO vehiculos VALUES (189, 'Mazda', 'CX-5 4WD', 2025, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 26.0, 30.0, 28.0, 41.84, 48.28, 45.06, 199.5, 'EPA FuelEconomy.gov', 48538);
INSERT INTO vehiculos VALUES (190, 'Mazda', 'Protege', 2000, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 23.0, 30.0, 26.0, 37.01, 48.28, 41.84, 212.4, 'EPA FuelEconomy.gov', 15811);
INSERT INTO vehiculos VALUES (191, 'Mercedes-Benz', 'C230 Kompressor', 2005, 'Turismo', 1.8, 4, 'Automática 5-vel.', 2, 'Gasolina Superior', 21.0, 29.0, 24.0, 33.8, 46.67, 38.62, 230.1, 'EPA FuelEconomy.gov', 20736);
INSERT INTO vehiculos VALUES (192, 'Mercedes-Benz', 'C300', 2010, 'Turismo', 3.0, 6, 'Automática 7-vel.', 2, 'Gasolina Superior', 18.0, 26.0, 21.0, 28.97, 41.84, 33.8, 263.0, 'EPA FuelEconomy.gov', 29398);
INSERT INTO vehiculos VALUES (193, 'Mercedes-Benz', 'C300', 2017, 'Turismo', 2.0, 4, 'Automática 7-vel.', 2, 'Gasolina Superior', 24.0, 34.0, 28.0, 38.62, 54.72, 45.06, 198.2, 'EPA FuelEconomy.gov', 38025);
INSERT INTO vehiculos VALUES (194, 'Mercedes-Benz', 'C300', 2022, 'Turismo', 2.0, 4, 'Automática 9-vel.', 2, 'Gasolina Superior', 25.0, 35.0, 29.0, 40.23, 56.33, 46.67, 189.5, 'EPA FuelEconomy.gov', 45315);
INSERT INTO vehiculos VALUES (195, 'Mercedes-Benz', 'GLC300', 2019, 'SUV', 2.0, 4, 'Automática 9-vel.', 2, 'Gasolina Superior', 22.0, 27.0, 24.0, 35.41, 43.45, 38.62, 229.9, 'EPA FuelEconomy.gov', 40570);
INSERT INTO vehiculos VALUES (196, 'Mercedes-Benz', 'GLC300', 2024, 'SUV', 2.0, 4, 'Automática 9-vel.', 2, 'Gasolina Superior', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 193.2, 'EPA FuelEconomy.gov', 47256);
INSERT INTO vehiculos VALUES (197, 'Mitsubishi', 'L200 2.4D 4x4', 2018, 'Pick-up', 2.4, 4, 'Manual 6 vel.', 3, 'Diésel', 18.6, 23.9, 20.8, 30.0, 38.5, 33.5, 303.9, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (198, 'Mitsubishi', 'L200 2.4D 4x4', 2024, 'Pick-up', 2.4, 4, 'Automática 6 vel.', 3, 'Diésel', 18.3, 23.5, 20.5, 29.5, 37.8, 33.0, 308.5, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (199, 'Mitsubishi', 'L200 2.5D 4x4', 2006, 'Pick-up', 2.5, 4, 'Manual 5 vel.', 3, 'Diésel', 17.1, 21.7, 19.1, 27.5, 35.0, 30.8, 330.5, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (200, 'Mitsubishi', 'Lancer', 2002, 'Turismo', 1.6, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 240.1, 'EPA FuelEconomy.gov', 17595);
INSERT INTO vehiculos VALUES (201, 'Mitsubishi', 'Lancer', 2006, 'Turismo', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 220.9, 'EPA FuelEconomy.gov', 21838);
INSERT INTO vehiculos VALUES (202, 'Mitsubishi', 'Lancer', 2010, 'Turismo', 2.0, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 23.0, 30.0, 26.0, 37.01, 48.28, 41.84, 212.4, 'EPA FuelEconomy.gov', 28593);
INSERT INTO vehiculos VALUES (203, 'Mitsubishi', 'Lancer', 2015, 'Turismo', 2.0, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 192.6, 'EPA FuelEconomy.gov', 35429);
INSERT INTO vehiculos VALUES (204, 'Mitsubishi', 'Mirage', 2001, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 24.0, 32.0, 27.0, 38.62, 51.5, 43.45, 204.5, 'EPA FuelEconomy.gov', 16667);
INSERT INTO vehiculos VALUES (205, 'Mitsubishi', 'Mirage', 2015, 'Turismo', 1.2, 3, 'Automática (CVT)', 1, 'Gasolina Regular', 36.0, 42.0, 39.0, 57.94, 67.59, 62.76, 141.7, 'EPA FuelEconomy.gov', 34989);
INSERT INTO vehiculos VALUES (206, 'Mitsubishi', 'Mirage', 2020, 'Turismo', 1.2, 3, 'Automática (CVT)', 1, 'Gasolina Regular', 36.0, 43.0, 39.0, 57.94, 69.2, 62.76, 141.7, 'EPA FuelEconomy.gov', 42228);
INSERT INTO vehiculos VALUES (207, 'Mitsubishi', 'Mirage', 2024, 'Turismo', 1.2, 3, 'Automática (CVT)', 1, 'Gasolina Regular', 36.0, 43.0, 39.0, 57.94, 69.2, 62.76, 141.1, 'EPA FuelEconomy.gov', 46778);
INSERT INTO vehiculos VALUES (208, 'Mitsubishi', 'Outlander 2WD', 2004, 'SUV', 2.4, 4, 'Automática (S4)', 1, 'Gasolina Regular', 19.0, 24.0, 21.0, 30.58, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 20216);
INSERT INTO vehiculos VALUES (209, 'Mitsubishi', 'Outlander 2WD', 2010, 'SUV', 2.4, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 21.0, 27.0, 24.0, 33.8, 43.45, 38.62, 230.1, 'EPA FuelEconomy.gov', 28774);
INSERT INTO vehiculos VALUES (210, 'Mitsubishi', 'Outlander 2WD', 2025, 'SUV', 2.5, 4, 'Automática (AV-S8)', 1, 'Gasolina Regular', 24.0, 31.0, 27.0, 38.62, 49.89, 43.45, 206.9, 'EPA FuelEconomy.gov', 48907);
INSERT INTO vehiculos VALUES (211, 'Mitsubishi', 'Outlander Sport 2WD', 2016, 'SUV', 2.0, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 24.0, 30.0, 27.0, 38.62, 48.28, 43.45, 203.8, 'EPA FuelEconomy.gov', 37257);
INSERT INTO vehiculos VALUES (212, 'Mitsubishi', 'Outlander Sport 2WD', 2022, 'SUV', 2.0, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 24.0, 30.0, 27.0, 38.62, 48.28, 43.45, 205.7, 'EPA FuelEconomy.gov', 44309);
INSERT INTO vehiculos VALUES (213, 'Nissan', 'Altima', 2002, 'Turismo', 2.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 27.0, 23.0, 32.19, 43.45, 37.01, 240.1, 'EPA FuelEconomy.gov', 17735);
INSERT INTO vehiculos VALUES (214, 'Nissan', 'Altima', 2015, 'Turismo', 2.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 27.0, 37.0, 31.0, 43.45, 59.55, 49.89, 180.2, 'EPA FuelEconomy.gov', 35019);
INSERT INTO vehiculos VALUES (215, 'Nissan', 'Altima Coupe', 2008, 'Compacto', 2.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 23.0, 31.0, 26.0, 37.01, 49.89, 41.84, 212.4, 'EPA FuelEconomy.gov', 24797);
INSERT INTO vehiculos VALUES (216, 'Nissan', 'Altima SR', 2024, 'Turismo', 2.0, 4, 'Automática (AV-S8)', 1, 'Gasolina Regular', 25.0, 34.0, 29.0, 40.23, 54.72, 46.67, 193.2, 'EPA FuelEconomy.gov', 47084);
INSERT INTO vehiculos VALUES (217, 'Nissan', 'Altima SR/Platinum', 2020, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 25.0, 34.0, 29.0, 40.23, 54.72, 46.67, 193.2, 'EPA FuelEconomy.gov', 41536);
INSERT INTO vehiculos VALUES (218, 'Nissan', 'Frontier 2WD', 2001, 'Pick-up', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 17.0, 22.0, 19.0, 27.36, 35.41, 30.58, 290.6, 'EPA FuelEconomy.gov', 16983);
INSERT INTO vehiculos VALUES (219, 'Nissan', 'Frontier 2WD', 2006, 'Pick-up', 2.5, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 22.0, 19.0, 27.36, 35.41, 30.58, 290.6, 'EPA FuelEconomy.gov', 22227);
INSERT INTO vehiculos VALUES (220, 'Nissan', 'Frontier 2WD', 2012, 'Pick-up', 2.5, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 22.0, 19.0, 27.36, 35.41, 30.58, 290.6, 'EPA FuelEconomy.gov', 31837);
INSERT INTO vehiculos VALUES (221, 'Nissan', 'Frontier 2WD', 2018, 'Pick-up', 2.5, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 17.0, 22.0, 19.0, 27.36, 35.41, 30.58, 290.2, 'EPA FuelEconomy.gov', 39509);
INSERT INTO vehiculos VALUES (222, 'Nissan', 'Frontier 2WD', 2024, 'Pick-up', 3.8, 6, 'Automática (S9)', 1, 'Gasolina Regular', 18.0, 24.0, 21.0, 28.97, 38.62, 33.8, 271.5, 'EPA FuelEconomy.gov', 47249);
INSERT INTO vehiculos VALUES (223, 'Nissan', 'Frontier D22 2.5D 4x4', 2005, 'Pick-up', 2.5, 4, 'Manual 5 vel.', 3, 'Diésel', 16.9, 21.6, 19.0, 27.2, 34.8, 30.5, 333.8, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (224, 'Nissan', 'Kicks', 2019, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 31.0, 36.0, 33.0, 49.89, 57.94, 53.11, 168.4, 'EPA FuelEconomy.gov', 41091);
INSERT INTO vehiculos VALUES (225, 'Nissan', 'Kicks', 2024, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 31.0, 36.0, 33.0, 49.89, 57.94, 53.11, 167.1, 'EPA FuelEconomy.gov', 47240);
INSERT INTO vehiculos VALUES (226, 'Nissan', 'Kicks', 2026, 'SUV', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 28.0, 35.0, 31.0, 45.06, 56.33, 49.89, 178.3, 'EPA FuelEconomy.gov', 49845);
INSERT INTO vehiculos VALUES (227, 'Nissan', 'NP300 Frontier 2.5D 4x4', 2020, 'Pick-up', 2.5, 4, 'Manual 6 vel.', 3, 'Diésel', 18.1, 23.0, 20.1, 29.2, 37.0, 32.4, 314.2, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (228, 'Nissan', 'NP300 Frontier 2.5D 4x4', 2024, 'Pick-up', 2.5, 4, 'Automática 7 vel.', 3, 'Diésel', 17.9, 22.7, 19.9, 28.8, 36.5, 32.0, 318.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (229, 'Nissan', 'Rogue FWD', 2008, 'SUV', 2.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 22.0, 27.0, 24.0, 35.41, 43.45, 38.62, 230.1, 'EPA FuelEconomy.gov', 25004);
INSERT INTO vehiculos VALUES (230, 'Nissan', 'Rogue FWD', 2014, 'SUV', 2.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 25.0, 32.0, 28.0, 40.23, 51.5, 45.06, 197.0, 'EPA FuelEconomy.gov', 34627);
INSERT INTO vehiculos VALUES (231, 'Nissan', 'Rogue FWD', 2024, 'SUV', 1.5, 3, 'Automática (AV-S8)', 1, 'Gasolina Regular', 30.0, 37.0, 33.0, 48.28, 59.55, 53.11, 167.1, 'EPA FuelEconomy.gov', 47633);
INSERT INTO vehiculos VALUES (232, 'Nissan', 'Rogue Sport', 2019, 'Turismo', 2.0, 4, 'Automática (AV-S7)', 1, 'Gasolina Regular', 27.0, 31.0, 28.0, 43.45, 49.89, 45.06, 197.6, 'EPA FuelEconomy.gov', 41100);
INSERT INTO vehiculos VALUES (233, 'Nissan', 'Sentra', 2001, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 23.0, 30.0, 26.0, 37.01, 48.28, 41.84, 212.4, 'EPA FuelEconomy.gov', 16673);
INSERT INTO vehiculos VALUES (234, 'Nissan', 'Sentra', 2006, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 24.0, 31.0, 27.0, 38.62, 49.89, 43.45, 204.5, 'EPA FuelEconomy.gov', 21844);
INSERT INTO vehiculos VALUES (235, 'Nissan', 'Sentra', 2012, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 26.0, 34.0, 29.0, 41.84, 54.72, 46.67, 190.4, 'EPA FuelEconomy.gov', 31397);
INSERT INTO vehiculos VALUES (236, 'Nissan', 'Sentra', 2017, 'Turismo', 1.6, 4, 'Automática (AV-S7)', 2, 'Gasolina Superior', 27.0, 33.0, 29.0, 43.45, 53.11, 46.67, 190.8, 'EPA FuelEconomy.gov', 38254);
INSERT INTO vehiculos VALUES (237, 'Nissan', 'Sentra', 2021, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 29.0, 39.0, 33.0, 46.67, 62.76, 53.11, 166.5, 'EPA FuelEconomy.gov', 43539);
INSERT INTO vehiculos VALUES (238, 'Nissan', 'Sentra', 2025, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 40.0, 34.0, 48.28, 64.37, 54.72, 162.8, 'EPA FuelEconomy.gov', 48500);
INSERT INTO vehiculos VALUES (239, 'Nissan', 'Versa', 2007, 'Turismo', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 26.0, 33.0, 28.0, 41.84, 53.11, 45.06, 197.2, 'EPA FuelEconomy.gov', 23273);
INSERT INTO vehiculos VALUES (240, 'Nissan', 'Versa', 2014, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 31.0, 39.0, 35.0, 49.89, 62.76, 56.33, 158.5, 'EPA FuelEconomy.gov', 33581);
INSERT INTO vehiculos VALUES (241, 'Nissan', 'Versa', 2019, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 31.0, 39.0, 34.0, 49.89, 62.76, 54.72, 162.8, 'EPA FuelEconomy.gov', 40634);
INSERT INTO vehiculos VALUES (242, 'Nissan', 'Versa', 2024, 'Turismo', 1.6, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 32.0, 40.0, 35.0, 51.5, 64.37, 56.33, 157.8, 'EPA FuelEconomy.gov', 47236);
INSERT INTO vehiculos VALUES (243, 'Ram', '1500 2WD', 2020, 'Pick-up', 3.0, 6, 'Automática 8-vel.', 3, 'Diésel', 22.0, 32.0, 26.0, 35.41, 51.5, 41.84, 242.3, 'EPA FuelEconomy.gov', 42154);
INSERT INTO vehiculos VALUES (244, 'Ram', '1500 4WD', 2023, 'Pick-up', 3.0, 6, 'Automática 8-vel.', 3, 'Diésel', 21.0, 29.0, 24.0, 33.8, 46.67, 38.62, 259.7, 'EPA FuelEconomy.gov', 46226);
INSERT INTO vehiculos VALUES (245, 'Subaru', 'Forester AWD', 2003, 'SUV', 2.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 24.0, 21.0, 30.58, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 19230);
INSERT INTO vehiculos VALUES (246, 'Subaru', 'Forester AWD', 2009, 'SUV', 2.5, 4, 'Automática (S4)', 1, 'Gasolina Regular', 20.0, 26.0, 22.0, 32.19, 41.84, 35.41, 251.0, 'EPA FuelEconomy.gov', 25364);
INSERT INTO vehiculos VALUES (247, 'Subaru', 'Forester AWD', 2016, 'SUV', 2.0, 4, 'Automática (AV-S8)', 2, 'Gasolina Superior', 23.0, 27.0, 25.0, 37.01, 43.45, 40.23, 223.1, 'EPA FuelEconomy.gov', 36148);
INSERT INTO vehiculos VALUES (248, 'Subaru', 'Forester AWD', 2022, 'SUV', 2.5, 4, 'Automática (AV-S7)', 1, 'Gasolina Regular', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 192.6, 'EPA FuelEconomy.gov', 44484);
INSERT INTO vehiculos VALUES (249, 'Subaru', 'Forester AWD', 2025, 'SUV', 2.5, 4, 'Automática (AV-S8)', 1, 'Gasolina Regular', 26.0, 33.0, 29.0, 41.84, 53.11, 46.67, 192.6, 'EPA FuelEconomy.gov', 47740);
INSERT INTO vehiculos VALUES (250, 'Subaru', 'Impreza 4-Door', 2022, 'Turismo', 2.0, 4, 'Automática (AV-S7)', 1, 'Gasolina Regular', 28.0, 36.0, 32.0, 45.06, 57.94, 51.5, 174.0, 'EPA FuelEconomy.gov', 44060);
INSERT INTO vehiculos VALUES (251, 'Subaru', 'Impreza AWD', 2004, 'Compacto', 2.0, 4, 'Automática 4-vel.', 2, 'Gasolina Superior', 17.0, 23.0, 19.0, 27.36, 37.01, 30.58, 290.6, 'EPA FuelEconomy.gov', 19504);
INSERT INTO vehiculos VALUES (252, 'Subaru', 'Impreza AWD', 2010, 'Turismo', 2.5, 4, 'Automática (S4)', 1, 'Gasolina Regular', 20.0, 26.0, 22.0, 32.19, 41.84, 35.41, 251.0, 'EPA FuelEconomy.gov', 28601);
INSERT INTO vehiculos VALUES (253, 'Subaru', 'Impreza AWD', 2016, 'Turismo', 2.0, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 28.0, 36.0, 31.0, 45.06, 57.94, 49.89, 179.0, 'EPA FuelEconomy.gov', 36820);
INSERT INTO vehiculos VALUES (254, 'Subaru', 'WRX', 2019, 'Turismo', 2.0, 4, 'Automática (AV-S8)', 2, 'Gasolina Superior', 18.0, 24.0, 21.0, 28.97, 38.62, 33.8, 261.0, 'EPA FuelEconomy.gov', 40104);
INSERT INTO vehiculos VALUES (255, 'Subaru', 'WRX', 2024, 'Turismo', 2.4, 4, 'Automática (AV-S8)', 2, 'Gasolina Superior', 18.0, 25.0, 21.0, 28.97, 40.23, 33.8, 262.2, 'EPA FuelEconomy.gov', 47581);
INSERT INTO vehiculos VALUES (256, 'Suzuki', 'Jimny 1.5L 4x4', 2023, 'SUV', 1.5, 4, 'Automática 4 vel.', 1, 'Gasolina Regular', 22.7, 27.3, 24.7, 36.5, 44.0, 39.8, 223.4, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (257, 'Suzuki', 'Swift 1.2L', 2022, 'Compacto', 1.2, 4, 'Automática CVT', 1, 'Gasolina Regular', 31.7, 39.1, 34.8, 51.0, 63.0, 56.0, 158.8, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (258, 'Toyota', '4Runner 2WD', 2001, 'SUV', 3.4, 6, 'Automática 4-vel.', 1, 'Gasolina Regular', 16.0, 19.0, 17.0, 25.75, 30.58, 27.36, 324.8, 'EPA FuelEconomy.gov', 17185);
INSERT INTO vehiculos VALUES (259, 'Toyota', '4Runner 2WD', 2006, 'SUV', 4.0, 6, 'Automática 5-vel.', 1, 'Gasolina Regular', 16.0, 20.0, 18.0, 25.75, 32.19, 28.97, 306.8, 'EPA FuelEconomy.gov', 22455);
INSERT INTO vehiculos VALUES (260, 'Toyota', '4Runner 2WD', 2012, 'SUV', 4.0, 6, 'Automática (S5)', 1, 'Gasolina Regular', 17.0, 23.0, 19.0, 27.36, 37.01, 30.58, 290.6, 'EPA FuelEconomy.gov', 32134);
INSERT INTO vehiculos VALUES (261, 'Toyota', '4Runner 2WD', 2018, 'SUV', 4.0, 6, 'Automática (S5)', 1, 'Gasolina Regular', 17.0, 21.0, 18.0, 27.36, 33.8, 28.97, 297.6, 'EPA FuelEconomy.gov', 39374);
INSERT INTO vehiculos VALUES (262, 'Toyota', '4Runner 2WD', 2024, 'SUV', 4.0, 6, 'Automática (S5)', 1, 'Gasolina Regular', 16.0, 19.0, 17.0, 25.75, 30.58, 27.36, 312.6, 'EPA FuelEconomy.gov', 47411);
INSERT INTO vehiculos VALUES (263, 'Toyota', 'Camry', 2006, 'Turismo', 2.4, 4, 'Automática 5-vel.', 1, 'Gasolina Regular', 21.0, 31.0, 25.0, 33.8, 49.89, 40.23, 220.9, 'EPA FuelEconomy.gov', 22012);
INSERT INTO vehiculos VALUES (264, 'Toyota', 'Camry', 2010, 'Turismo', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 22.0, 32.0, 26.0, 35.41, 51.5, 41.84, 212.4, 'EPA FuelEconomy.gov', 26422);
INSERT INTO vehiculos VALUES (265, 'Toyota', 'Camry', 2015, 'Turismo', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 25.0, 34.0, 28.0, 40.23, 54.72, 45.06, 194.5, 'EPA FuelEconomy.gov', 35734);
INSERT INTO vehiculos VALUES (266, 'Toyota', 'Camry', 2020, 'Turismo', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 29.0, 41.0, 34.0, 46.67, 65.98, 54.72, 164.0, 'EPA FuelEconomy.gov', 42015);
INSERT INTO vehiculos VALUES (267, 'Toyota', 'Camry LE/SE', 2024, 'Turismo', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 28.0, 39.0, 32.0, 45.06, 62.76, 51.5, 174.0, 'EPA FuelEconomy.gov', 47090);
INSERT INTO vehiculos VALUES (268, 'Toyota', 'Camry Solara', 2001, 'Turismo', 2.2, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 20.0, 29.0, 24.0, 32.19, 46.67, 38.62, 230.1, 'EPA FuelEconomy.gov', 16696);
INSERT INTO vehiculos VALUES (269, 'Toyota', 'Corolla', 2000, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 25.0, 34.0, 28.0, 40.23, 54.72, 45.06, 197.2, 'EPA FuelEconomy.gov', 15844);
INSERT INTO vehiculos VALUES (270, 'Toyota', 'Corolla', 2004, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 25.0, 34.0, 28.0, 40.23, 54.72, 45.06, 197.2, 'EPA FuelEconomy.gov', 19675);
INSERT INTO vehiculos VALUES (271, 'Toyota', 'Corolla', 2008, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 26.0, 35.0, 29.0, 41.84, 56.33, 46.67, 190.4, 'EPA FuelEconomy.gov', 24320);
INSERT INTO vehiculos VALUES (272, 'Toyota', 'Corolla', 2012, 'Turismo', 1.8, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 26.0, 34.0, 29.0, 41.84, 54.72, 46.67, 190.4, 'EPA FuelEconomy.gov', 32181);
INSERT INTO vehiculos VALUES (273, 'Toyota', 'Corolla', 2020, 'Turismo', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 38.0, 33.0, 48.28, 61.15, 53.11, 165.9, 'EPA FuelEconomy.gov', 41217);
INSERT INTO vehiculos VALUES (274, 'Toyota', 'Corolla', 2024, 'Turismo', 2.0, 4, 'Automática (AV-S10)', 1, 'Gasolina Regular', 32.0, 41.0, 35.0, 51.5, 65.98, 56.33, 157.8, 'EPA FuelEconomy.gov', 47343);
INSERT INTO vehiculos VALUES (275, 'Toyota', 'Corolla (1-mode TM)', 2026, 'Turismo', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 32.0, 41.0, 35.0, 51.5, 65.98, 56.33, 157.8, 'EPA FuelEconomy.gov', 49807);
INSERT INTO vehiculos VALUES (276, 'Toyota', 'Corolla Cross', 2022, 'SUV', 2.0, 4, 'Automática (AV-S10)', 1, 'Gasolina Regular', 31.0, 33.0, 32.0, 49.89, 53.11, 51.5, 170.9, 'EPA FuelEconomy.gov', 44588);
INSERT INTO vehiculos VALUES (277, 'Toyota', 'Corolla Cross', 2025, 'SUV', 2.0, 4, 'Automática (AV-S10)', 1, 'Gasolina Regular', 31.0, 33.0, 32.0, 49.89, 53.11, 51.5, 171.5, 'EPA FuelEconomy.gov', 48911);
INSERT INTO vehiculos VALUES (278, 'Toyota', 'Corolla Hybrid', 2020, 'Híbrido', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 53.0, 52.0, 52.0, 85.3, 83.69, 83.69, 105.6, 'EPA FuelEconomy.gov', 41214);
INSERT INTO vehiculos VALUES (279, 'Toyota', 'Corolla Hybrid', 2026, 'Híbrido', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 53.0, 46.0, 50.0, 85.3, 74.03, 80.47, 109.4, 'EPA FuelEconomy.gov', 49804);
INSERT INTO vehiculos VALUES (280, 'Toyota', 'Corolla Hybrid (Normal/Eco Modes)', 2024, 'Híbrido', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 53.0, 46.0, 50.0, 85.3, 74.03, 80.47, 109.4, 'EPA FuelEconomy.gov', 47339);
INSERT INTO vehiculos VALUES (281, 'Toyota', 'Corolla LE Eco', 2016, 'Turismo', 1.8, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 30.0, 40.0, 34.0, 48.28, 64.37, 54.72, 163.4, 'EPA FuelEconomy.gov', 36803);
INSERT INTO vehiculos VALUES (282, 'Toyota', 'Echo', 2000, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 26.0, 34.0, 30.0, 41.84, 54.72, 48.28, 184.1, 'EPA FuelEconomy.gov', 15846);
INSERT INTO vehiculos VALUES (283, 'Toyota', 'Echo', 2003, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 28.0, 36.0, 31.0, 45.06, 57.94, 49.89, 178.1, 'EPA FuelEconomy.gov', 18606);
INSERT INTO vehiculos VALUES (284, 'Toyota', 'Echo', 2005, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 28.0, 36.0, 31.0, 45.06, 57.94, 49.89, 178.1, 'EPA FuelEconomy.gov', 20799);
INSERT INTO vehiculos VALUES (285, 'Toyota', 'Fortuner 2.8D 4x4', 2022, 'SUV', 2.8, 4, 'Automática 6 vel.', 3, 'Diésel', 17.1, 21.7, 19.0, 27.5, 35.0, 30.6, 332.7, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (286, 'Toyota', 'Hilux 2.4D 4x4', 2016, 'Pick-up', 2.4, 4, 'Manual 6 vel.', 3, 'Diésel', 19.0, 23.6, 21.0, 30.5, 38.0, 33.8, 301.2, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (287, 'Toyota', 'Hilux 2.4D 4x4', 2021, 'Pick-up', 2.4, 4, 'Automática 6 vel.', 3, 'Diésel', 18.5, 23.1, 20.4, 29.8, 37.2, 32.8, 310.4, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (288, 'Toyota', 'Hilux 2.5D 4x4', 2007, 'Pick-up', 2.5, 4, 'Manual 5 vel.', 3, 'Diésel', 18.0, 22.7, 20.0, 29.0, 36.5, 32.2, 316.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (289, 'Toyota', 'Hilux 2.8D 4x4', 2002, 'Pick-up', 2.8, 4, 'Manual 5 vel.', 3, 'Diésel', 16.5, 20.8, 18.3, 26.5, 33.5, 29.5, 345.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (290, 'Toyota', 'Hilux 2.8D SRV 4x4', 2024, 'Pick-up', 2.8, 4, 'Automática 6 vel.', 3, 'Diésel', 17.7, 22.7, 19.8, 28.5, 36.5, 31.8, 320.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (291, 'Toyota', 'Hilux 3.0D SRV 4x4', 2012, 'Pick-up', 3.0, 4, 'Manual 5 vel.', 3, 'Diésel', 17.3, 21.9, 19.3, 27.8, 35.2, 31.0, 328.4, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (292, 'Toyota', 'Land Cruiser Prado 2.8D', 2021, 'SUV', 2.8, 4, 'Automática 6 vel.', 3, 'Diésel', 16.5, 21.1, 18.3, 26.5, 34.0, 29.5, 345.1, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (293, 'Toyota', 'Land Cruiser Prado 3.0D', 2005, 'SUV', 3.0, 4, 'Automática 4 vel.', 3, 'Diésel', 14.9, 19.3, 16.8, 24.0, 31.0, 27.0, 377.0, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (294, 'Toyota', 'Prius', 2005, 'Híbrido', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 48.0, 45.0, 46.0, 77.25, 72.42, 74.03, 120.0, 'EPA FuelEconomy.gov', 20934);
INSERT INTO vehiculos VALUES (295, 'Toyota', 'Prius', 2023, 'Híbrido', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 57.0, 56.0, 57.0, 91.73, 90.12, 91.73, 96.3, 'EPA FuelEconomy.gov', 46359);
INSERT INTO vehiculos VALUES (296, 'Toyota', 'Prius', 2025, 'Híbrido', 2.0, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 57.0, 56.0, 57.0, 91.73, 90.12, 91.73, 96.3, 'EPA FuelEconomy.gov', 48861);
INSERT INTO vehiculos VALUES (297, 'Toyota', 'Prius c', 2012, 'Híbrido', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 53.0, 46.0, 50.0, 85.3, 74.03, 80.47, 110.4, 'EPA FuelEconomy.gov', 32183);
INSERT INTO vehiculos VALUES (298, 'Toyota', 'Prius c', 2017, 'Híbrido', 1.5, 4, 'Automática (CVT)', 1, 'Gasolina Regular', 48.0, 43.0, 46.0, 77.25, 69.2, 74.03, 119.9, 'EPA FuelEconomy.gov', 38508);
INSERT INTO vehiculos VALUES (299, 'Toyota', 'RAV4', 2014, 'SUV', 2.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 23.0, 30.0, 26.0, 37.01, 48.28, 41.84, 210.0, 'EPA FuelEconomy.gov', 34630);
INSERT INTO vehiculos VALUES (300, 'Toyota', 'RAV4', 2019, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 26.0, 35.0, 30.0, 41.84, 56.33, 48.28, 187.7, 'EPA FuelEconomy.gov', 41122);
INSERT INTO vehiculos VALUES (301, 'Toyota', 'RAV4', 2023, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 27.0, 35.0, 30.0, 43.45, 56.33, 48.28, 183.9, 'EPA FuelEconomy.gov', 46067);
INSERT INTO vehiculos VALUES (302, 'Toyota', 'RAV4', 2025, 'SUV', 2.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 27.0, 35.0, 30.0, 43.45, 56.33, 48.28, 181.4, 'EPA FuelEconomy.gov', 48910);
INSERT INTO vehiculos VALUES (303, 'Toyota', 'RAV4 2WD', 2001, 'SUV', 2.0, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 240.1, 'EPA FuelEconomy.gov', 17188);
INSERT INTO vehiculos VALUES (304, 'Toyota', 'RAV4 2WD', 2005, 'SUV', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 21.0, 27.0, 23.0, 33.8, 43.45, 37.01, 240.1, 'EPA FuelEconomy.gov', 21347);
INSERT INTO vehiculos VALUES (305, 'Toyota', 'RAV4 2WD', 2009, 'SUV', 2.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 22.0, 28.0, 24.0, 35.41, 45.06, 38.62, 230.1, 'EPA FuelEconomy.gov', 26160);
INSERT INTO vehiculos VALUES (306, 'Toyota', 'RAV4 Hybrid AWD', 2020, 'Híbrido', 2.5, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 41.0, 38.0, 40.0, 65.98, 61.15, 64.37, 138.6, 'EPA FuelEconomy.gov', 42187);
INSERT INTO vehiculos VALUES (307, 'Toyota', 'RAV4 Hybrid AWD', 2024, 'Híbrido', 2.5, 4, 'Automática (AV-S6)', 1, 'Gasolina Regular', 41.0, 38.0, 39.0, 65.98, 61.15, 62.76, 139.2, 'EPA FuelEconomy.gov', 47392);
INSERT INTO vehiculos VALUES (308, 'Toyota', 'Raize 1.2L', 2023, 'SUV', 1.2, 3, 'Automática CVT', 1, 'Gasolina Regular', 29.8, 36.0, 32.6, 48.0, 58.0, 52.5, 169.3, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (309, 'Toyota', 'Rush 1.5L', 2021, 'SUV', 1.5, 4, 'Automática 4 vel.', 1, 'Gasolina Regular', 24.2, 29.8, 26.7, 39.0, 48.0, 43.0, 206.7, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (310, 'Toyota', 'Tacoma 2WD', 2001, 'Pick-up', 2.4, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 22.0, 20.0, 30.58, 35.41, 32.19, 276.1, 'EPA FuelEconomy.gov', 16989);
INSERT INTO vehiculos VALUES (311, 'Toyota', 'Tacoma 2WD', 2006, 'Pick-up', 2.7, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 18.0, 24.0, 21.0, 28.97, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 22232);
INSERT INTO vehiculos VALUES (312, 'Toyota', 'Tacoma 2WD', 2010, 'Pick-up', 2.7, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 19.0, 25.0, 21.0, 30.58, 40.23, 33.8, 263.0, 'EPA FuelEconomy.gov', 29519);
INSERT INTO vehiculos VALUES (313, 'Toyota', 'Tacoma 2WD', 2016, 'Pick-up', 2.7, 4, 'Automática (S6)', 1, 'Gasolina Regular', 19.0, 23.0, 21.0, 30.58, 37.01, 33.8, 263.5, 'EPA FuelEconomy.gov', 36918);
INSERT INTO vehiculos VALUES (314, 'Toyota', 'Tacoma 2WD', 2021, 'Pick-up', 2.7, 4, 'Automática (S6)', 1, 'Gasolina Regular', 20.0, 23.0, 21.0, 32.19, 37.01, 33.8, 262.8, 'EPA FuelEconomy.gov', 43083);
INSERT INTO vehiculos VALUES (315, 'Toyota', 'Tacoma SR5/Sport/PreRunner 2WD', 2025, 'Pick-up', 2.4, 4, 'Automática (S8)', 1, 'Gasolina Regular', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 244.2, 'EPA FuelEconomy.gov', 48871);
INSERT INTO vehiculos VALUES (316, 'Toyota', 'Yaris', 2007, 'Compacto', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 29.0, 35.0, 31.0, 46.67, 56.33, 49.89, 178.1, 'EPA FuelEconomy.gov', 22749);
INSERT INTO vehiculos VALUES (317, 'Toyota', 'Yaris', 2010, 'Compacto', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 29.0, 35.0, 31.0, 46.67, 56.33, 49.89, 178.1, 'EPA FuelEconomy.gov', 29629);
INSERT INTO vehiculos VALUES (318, 'Toyota', 'Yaris', 2014, 'Turismo', 1.5, 4, 'Automática 4-vel.', 1, 'Gasolina Regular', 30.0, 35.0, 32.0, 48.28, 56.33, 51.5, 172.7, 'EPA FuelEconomy.gov', 33925);
INSERT INTO vehiculos VALUES (319, 'Toyota', 'Yaris', 2020, 'Turismo', 1.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 32.0, 40.0, 35.0, 51.5, 64.37, 56.33, 156.6, 'EPA FuelEconomy.gov', 42000);
INSERT INTO vehiculos VALUES (320, 'Toyota', 'Yaris Sedán 1.5L', 2024, 'Turismo', 1.5, 4, 'Automática CVT', 1, 'Gasolina Regular', 28.9, 36.0, 32.0, 46.5, 58.0, 51.5, 172.6, 'Ficha técnica oficial (HN)', NULL);
INSERT INTO vehiculos VALUES (321, 'Toyota', 'Yaris iA', 2018, 'Compacto', 1.5, 4, 'Automática (S6)', 1, 'Gasolina Regular', 32.0, 40.0, 35.0, 51.5, 64.37, 56.33, 154.7, 'EPA FuelEconomy.gov', 39421);
INSERT INTO vehiculos VALUES (322, 'Volkswagen', 'GTI', 2007, 'Turismo', 2.0, 4, 'Automática (S6)', 2, 'Gasolina Superior', 22.0, 29.0, 25.0, 35.41, 46.67, 40.23, 220.9, 'EPA FuelEconomy.gov', 22780);
INSERT INTO vehiculos VALUES (323, 'Volkswagen', 'Jetta', 2001, 'Turismo', 1.8, 4, 'Automática 4-vel.', 2, 'Gasolina Superior', 20.0, 26.0, 22.0, 32.19, 41.84, 35.41, 251.0, 'EPA FuelEconomy.gov', 16715);
INSERT INTO vehiculos VALUES (324, 'Volkswagen', 'Jetta', 2002, 'Turismo', 1.9, 4, 'Automática 4-vel.', 3, 'Diésel', 29.0, 40.0, 33.0, 46.67, 64.37, 53.11, 191.7, 'EPA FuelEconomy.gov', 17648);
INSERT INTO vehiculos VALUES (325, 'Volkswagen', 'Jetta', 2006, 'Turismo', 1.9, 4, 'Automática (S6)', 3, 'Diésel', 30.0, 38.0, 33.0, 48.28, 61.15, 53.11, 191.7, 'EPA FuelEconomy.gov', 21893);
INSERT INTO vehiculos VALUES (326, 'Volkswagen', 'Jetta', 2013, 'Turismo', 2.0, 4, 'Automática (AM-S6)', 3, 'Diésel', 29.0, 37.0, 32.0, 46.67, 59.55, 51.5, 197.6, 'EPA FuelEconomy.gov', 32716);
INSERT INTO vehiculos VALUES (327, 'Volkswagen', 'Jetta', 2014, 'Turismo', 1.8, 4, 'Automática (S6)', 1, 'Gasolina Regular', 25.0, 36.0, 29.0, 40.23, 57.94, 46.67, 191.4, 'EPA FuelEconomy.gov', 33928);
INSERT INTO vehiculos VALUES (328, 'Volkswagen', 'Jetta', 2015, 'Turismo', 2.0, 4, 'Automática (AM-S6)', 3, 'Diésel', 31.0, 43.0, 35.0, 49.89, 69.2, 56.33, 178.3, 'EPA FuelEconomy.gov', 35433);
INSERT INTO vehiculos VALUES (329, 'Volkswagen', 'Jetta', 2019, 'Turismo', 1.4, 4, 'Automática (S8)', 1, 'Gasolina Regular', 30.0, 40.0, 34.0, 48.28, 64.37, 54.72, 162.8, 'EPA FuelEconomy.gov', 39875);
INSERT INTO vehiculos VALUES (330, 'Volkswagen', 'Jetta', 2024, 'Turismo', 1.5, 4, 'Automática (S8)', 1, 'Gasolina Regular', 30.0, 41.0, 34.0, 48.28, 65.98, 54.72, 163.4, 'EPA FuelEconomy.gov', 47055);
INSERT INTO vehiculos VALUES (331, 'Volkswagen', 'Tiguan', 2010, 'SUV', 2.0, 4, 'Automática (S6)', 2, 'Gasolina Superior', 18.0, 24.0, 21.0, 28.97, 38.62, 33.8, 263.0, 'EPA FuelEconomy.gov', 28784);
INSERT INTO vehiculos VALUES (332, 'Volkswagen', 'Tiguan', 2016, 'SUV', 2.0, 4, 'Automática (S6)', 2, 'Gasolina Superior', 21.0, 26.0, 23.0, 33.8, 41.84, 37.01, 244.2, 'EPA FuelEconomy.gov', 36604);
INSERT INTO vehiculos VALUES (333, 'Volkswagen', 'Tiguan', 2021, 'SUV', 2.0, 4, 'Automática (S8)', 1, 'Gasolina Regular', 23.0, 29.0, 25.0, 37.01, 46.67, 40.23, 219.3, 'EPA FuelEconomy.gov', 43019);
INSERT INTO vehiculos VALUES (334, 'Volkswagen', 'Tiguan S', 2025, 'SUV', 2.0, 4, 'Automática (S8)', 1, 'Gasolina Regular', 26.0, 34.0, 29.0, 41.84, 54.72, 46.67, 190.8, 'EPA FuelEconomy.gov', 49048);

COMMIT;
