# GeoFleet Full-Stack Implementation Plan

> **For agentic workers:** This plan is executed natively in this session.

**Goal:** Replace GeoFleet's mock spatial data and simulated benchmarks with a repeatable PostGIS seed, live Next.js APIs, real PostgreSQL plans/timings, and a connected single-screen dashboard.

**Architecture:** Keep the existing Prisma 7 PostgreSQL adapter and App Router. Put parameterized PostGIS statements and execution-plan parsing in server-only library modules, expose thin route handlers, seed with deterministic upserts and batched telemetry inserts, and give the client a typed API layer that maps responses into the current view model.

**Tech Stack:** Next.js 16 Route Handlers, TypeScript, Prisma 7 with PrismaPg, PostgreSQL/PostGIS, React Leaflet.

**Spec:** User-provided full-stack GeoFleet implementation prompt in the conversation.

## Global Constraints

- Preserve the current single-screen dispatch dashboard; add no authentication, user management, or navigation.
- Use the existing eight tables and actual Prisma enum/index names; do not alter or reorder the PostGIS and dispatch migrations.
- Use parameterized SQL and report real `EXPLAIN (ANALYZE, FORMAT JSON)` execution time and plan node for each spatial query.
- Seed 1 city, 5 zones, 4 restrictions, 4 warehouses, 15,000 customers, 1,000 drivers, 2,500 orders, and 150,000 GPS logs without truncating unrelated data.
- GiST control toggles the six query-critical indexes and reruns the selected query.
- Add `pb-10` to the left workbench and document setup and seed commands in README.

## Review Focus

- Existing rows and foreign keys survive repeated seed runs; use a deterministic GeoFleet ID range and upserts.
- Null or invalid customer/driver/route geometries do not break query endpoints; validate request parameters and filter null geometries.
- Q2 map clicks support arbitrary coordinates as well as customer IDs.
- Spatial index status is derived from PostgreSQL catalog state, including partial/missing indexes.
- Query plans report nested scan node types and actual rows without exposing SQL parameters or secrets.

---

### Task 1: Seed generator and data

**Files:** Create `scripts/seed.ts`; modify `package.json` and `prisma7.config.ts` only if needed to expose `npm run db:seed`.

- [ ] Generate deterministic corridor records with supported schema enum values and route/restriction intersections.
- [ ] Upsert fixed IDs for dimension/entity rows and insert GPS logs in bounded batches, preserving unrelated IDs and rows.
- [ ] Run against the local PostGIS database only when explicitly available; otherwise typecheck the script.

### Task 2: Spatial SQL and metrics service

**Files:** Create `lib/server/spatial-service.ts` and `lib/server/index-service.ts`.

- [ ] Implement map GeoJSON/data loading and the five parameterized query statements.
- [ ] For each query, execute `EXPLAIN (ANALYZE, FORMAT JSON)`, recursively extract the dominant scan node and actual rows, then fetch typed result rows.
- [ ] Add PostgreSQL catalog-backed index status and transactional GiST create/drop operations using the six existing Prisma-declared index names.

### Task 3: Route handlers

**Files:** Create `app/api/map-data/route.ts`, `app/api/index/status/route.ts`, `app/api/index/toggle/route.ts`, and five `app/api/queries/*/route.ts` files.

- [ ] Keep handlers thin, validate query/body parameters, return stable JSON contracts, and map database errors to safe responses.

### Task 4: Typed frontend API and live dashboard

**Files:** Create `lib/api-client.ts`; modify `components/geofleet/DispatchWorkspace.tsx`, `SpatialQueryPanel.tsx`, `MapCanvas.tsx`, `IndexToggleHeader.tsx`, and related view types.

- [ ] Load map entities and live index status on mount; render live layers and counts.
- [ ] Replace local query helpers with endpoint calls, use returned execution metrics and SQL, and support map-click Q2 requests.
- [ ] Toggle index state through the API and immediately rerun the active query; preserve the existing layout and `pb-10` sidebar spacing.

### Task 5: Documentation and verification

**Files:** Replace `README.md`; modify `.env.example` if required.

- [ ] Document PostGIS startup, migrations, generation, seed, development, and index-toggle effects.
- [ ] Run `npm run typecheck` and `npm run build`; report database-dependent checks that could not be run.
