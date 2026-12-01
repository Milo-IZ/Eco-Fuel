# Eco-Fuel

Aplicación web y base de datos de vehículos para el proyecto Eco-Fuel.

## Estructura

- `ecofuel-web/` — Aplicación web (Vite + TypeScript + Cloudflare Workers).
- `data/` — Scripts, esquema SQL, base de datos SQLite y datasets (`CSV`/`JSON`).

## Inicio rápido

Requisitos: Node.js (LTS) y npm.

```bash
cd ecofuel-web
npm install
npm run types
npm run dev
```

## Scripts disponibles (dentro de `ecofuel-web/`)

- `npm run dev` — Inicia el servidor local de desarrollo (`cf dev`).
- `npm run build` — Genera el build de producción (`cf build`).
- `npm run types` — Regenera los tipos de Cloudflare Workers en `.cloudflare/types`.
- `npm run typecheck` — Verifica tipos de cliente y worker.
- `npm run deploy` — Despliega en Cloudflare Workers (`cf deploy`).
