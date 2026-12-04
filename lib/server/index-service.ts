import { prisma } from "@/lib/prisma"

const spatialIndexes = [
  {
    name: "drivers_current_location_gist_idx",
    table: "drivers",
    column: "current_location",
  },
  {
    name: "customers_address_point_gist_idx",
    table: "customers",
    column: "address_point",
  },
  {
    name: "delivery_zones_geom_gist_idx",
    table: "delivery_zones",
    column: "geom",
  },
  {
    name: "restricted_areas_geom_gist_idx",
    table: "restricted_areas",
    column: "geom",
  },
  {
    name: "orders_delivery_route_gist_idx",
    table: "orders",
    column: "delivery_route",
  },
  {
    name: "driver_gps_logs_recorded_point_gist_idx",
    table: "driver_gps_logs",
    column: "recorded_point",
  },
] as const

export type SpatialIndexState = {
  enabled: boolean
  activeCount: number
  totalCount: number
  indexes: Array<{ name: string; enabled: boolean }>
}

export async function getSpatialIndexStatus(): Promise<SpatialIndexState> {
  const rows = await prisma.$queryRaw<
    Array<{ name: string; enabled: boolean }>
  >`
    SELECT wanted.name,
      EXISTS (
        SELECT 1 FROM pg_class idx
        JOIN pg_index ix ON ix.indexrelid = idx.oid
        JOIN pg_am am ON am.oid = idx.relam
        JOIN pg_namespace ns ON ns.oid = idx.relnamespace
        WHERE idx.relname = wanted.name AND ns.nspname = current_schema()
          AND ix.indisvalid AND am.amname = 'gist'
      ) AS enabled
    FROM unnest(${spatialIndexes.map((index) => index.name)}::text[]) AS wanted(name)
    ORDER BY wanted.name
  `
  const activeCount = rows.filter((row) => row.enabled).length
  return {
    enabled: activeCount === spatialIndexes.length,
    activeCount,
    totalCount: spatialIndexes.length,
    indexes: rows,
  }
}

export async function setSpatialIndexes(enabled: boolean) {
  const startedAt = performance.now()
  await prisma.$transaction(async (transaction) => {
    for (const index of spatialIndexes) {
      if (enabled) {
        await transaction.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS "${index.name}" ON "${index.table}" USING GIST ("${index.column}")`
        )
      } else {
        await transaction.$executeRawUnsafe(
          `DROP INDEX IF EXISTS "${index.name}"`
        )
      }
    }
    for (const table of new Set(spatialIndexes.map((index) => index.table))) {
      await transaction.$executeRawUnsafe(`ANALYZE "${table}"`)
    }
  })
  const durationMs = Number((performance.now() - startedAt).toFixed(2))
  return {
    ...(await getSpatialIndexStatus()),
    indexesAffected: spatialIndexes.length,
    durationMs,
  }
}
