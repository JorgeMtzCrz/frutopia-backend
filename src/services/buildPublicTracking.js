import { query } from "../config/db.js";

export async function buildPublicTrackingBySlug(slug) {
  const saleResult = await query(
    `
    SELECT id, name, sale_date, status, public_tracking_slug
    FROM weekly_sales
    WHERE public_tracking_slug = $1
    LIMIT 1
    `,
    [slug]
  );

  if (saleResult.rows.length === 0) {
    return null;
  }

  const sale = saleResult.rows[0];

  const routeResult = await query(
    `
    SELECT
      wsrp.id,
      wsrp.sort_order,
      wsrp.planned_time,
      wsrp.estimated_time,
      wsrp.actual_arrival_time,
      wsrp.actual_departure_time,
      wsrp.status,
      rp.name AS route_point_name
    FROM weekly_sale_route_points wsrp
    INNER JOIN route_points rp ON rp.id = wsrp.route_point_id
    WHERE wsrp.weekly_sale_id = $1
    ORDER BY wsrp.sort_order ASC
    `,
    [sale.id]
  );

  const totalDelayResult = await query(
    `
    SELECT COALESCE(SUM(delay_minutes), 0) AS total_delay
    FROM route_status_logs
    WHERE weekly_sale_id = $1
    `,
    [sale.id]
  );

  const currentPoint = routeResult.rows.find((row) => row.status === "current") || null;
  const nextPoint = routeResult.rows.find((row) => row.status === "pending") || null;

  return {
    sale,
    currentPoint,
    nextPoint,
    totalDelayMinutes: Number(totalDelayResult.rows[0].total_delay || 0),
    routePoints: routeResult.rows,
    message: currentPoint
      ? `Estamos actualmente en ${currentPoint.route_point_name}`
      : nextPoint
      ? `Vamos en camino a ${nextPoint.route_point_name}`
      : "Ruta finalizada",
  };
}