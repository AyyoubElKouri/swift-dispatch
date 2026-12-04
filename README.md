# GeoFleet

GeoFleet is a single-screen dispatch dashboard backed by PostgreSQL and PostGIS. It includes five live spatial queries, a GeoJSON map API, GiST index controls, and query-plan timing from PostgreSQL.

## Requirements

- Node.js 24 or newer
- npm
- Docker with Compose

## Local setup

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:migrate
npm run db:generate
npm run db:seed
npm run dev
```

The local PostGIS service listens on port `5435`. `DATABASE_URL` is read from `.env`; do not expose it to the browser.

## Seed data

`npm run db:seed` inserts the Casablanca–Mohammedia corridor, five delivery zones, four restricted areas and warehouses, 15,000 customers, 1,000 drivers, 2,500 orders, and 150,000 GPS logs. The script uses stable IDs and upserts its own records, so rerunning it refreshes the same sample data without truncating unrelated rows.

## API

- `GET /api/map-data` returns GeoJSON geometries and the entities used by the map.
- `GET /api/index/status` reports the six benchmark GiST indexes.
- `POST /api/index/toggle` accepts `{ "enabled": true }` or `{ "enabled": false }`.
- `GET /api/queries/nearest-drivers?warehouseId=930001`
- `GET /api/queries/customer-zone?customerId=940001` or `?lat=33.607&lon=-7.562`
- `GET /api/queries/orders-radius?warehouseId=930001&radiusKm=2.5`
- `GET /api/queries/restricted-alerts`
- `GET /api/queries/district-stats`

Each query endpoint returns result data and actual `EXPLAIN (ANALYZE, FORMAT JSON)` timing and scan-plan metrics. The GiST switch creates or drops the six benchmark indexes and runs `ANALYZE`; use it only in a development or benchmark database because dropping those indexes affects all database clients. The indexes are also declared in `schema.prisma`, so restore them with the switch before running Prisma migrations after benchmarking.

## Useful commands

- `npm run typecheck`
- `npm run build`
- `npm run db:studio`
- `npm run db:down` (keeps the database volume)
