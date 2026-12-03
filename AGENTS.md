<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# swift-dispatch

Next.js 16 App Router app with shadcn/ui, Prisma 7, and PostGIS.

## Commands

- Dev: `npm run dev`. Build: `npm run build`.
- Verify changes with `npm run typecheck`. There is no test suite and no `npm test`.
- `npm run lint` is currently red on two pre-existing errors; see Known baseline.
- `npm run format` rewrites files with Prettier.

Use npm only (the lockfile is `package-lock.json`). `README.md` is the stock shadcn template; trust `package.json` and this file instead.

## Database and Prisma

- Start PostGIS before any migration or query: `npm run db:up`. It runs `postgis/postgis:16-3.4` on host port `5435`; `db:down` keeps the volume.
- `DATABASE_URL` is in `.env` (ignored) and `.env.example`. `lib/prisma.ts` throws if it is unset.
- Prisma 7 reads its datasource URL from `prisma7.config.ts`, not `schema.prisma`.
- The client is generated into `lib/generated/prisma` (gitignored) by `postinstall` or `npm run db:generate`. Import it from `@/lib/generated/prisma/client`, never from `@prisma/client`.
- Use the shared client in `@/lib/prisma` (singleton plus `PrismaPg` adapter). Do not create another `PrismaClient`.
- After editing `schema.prisma`, run `npm run db:migrate` and then `npm run db:generate`.
- Geometry columns are `Unsupported("geometry(..., 4326)")` and are absent from the typed client. Query them with `prisma.$queryRaw` and PostGIS functions such as `ST_AsGeoJSON` or `ST_DWithin`.
- Keep spatial indexes declared as `@@index([field], type: Gist, map: "...")` in `schema.prisma`. A GiST index created only in SQL makes `prisma migrate dev` report drift and offer to drop it.
- Do not delete or reorder `prisma/migrations/20261203190000_enable_postgis`; the geometry columns need it to run first.

## Stack conventions

- shadcn uses the `base-nova` style with Base UI (`@base-ui/react`), not Radix. Icons come from `@phosphor-icons/react`, not lucide.
- `cn` is re-exported from the `cn` package in `@/lib/utils`.
- Add UI components with `npx shadcn@latest add <name>`; aliases are in `components.json`.
- Tailwind v4 is configured in `app/globals.css`; there is no `tailwind.config.*`.
- Prettier uses no semicolons, double quotes, and sorts Tailwind classes with `cn` and `cva`.
- `@/*` maps to the repo root.

## Layout

`app/` holds App Router routes, `components/ui/` holds shadcn components, and `hooks/` and `lib/` hold shared code.

## Known baseline

- `npm run lint` fails on `components/ui/carousel.tsx:98` and `hooks/use-mobile.ts:14` with `react-hooks/set-state-in-effect`. These are pre-existing, not caused by new work.
