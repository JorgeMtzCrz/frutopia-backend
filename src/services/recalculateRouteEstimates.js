import { addMinutesToTime } from "../utils/routeTiming.js";

export async function recalculateRouteEstimates(client, weeklySaleId, delayMinutesToApply = 0) {
  const routeResult = await client.query(
    `
    SELECT id, sort_order, planned_time, estimated_time, status
    FROM weekly_sale_route_points
    WHERE weekly_sale_id = $1
    ORDER BY sort_order ASC
    `,
    [weeklySaleId]
  );

  const rows = routeResult.rows;

  let accumulatedDelay = 0;

  const currentPoint = rows.find((row) => row.status === "current");

  if (currentPoint?.actual_arrival_time) {
    accumulatedDelay += delayMinutesToApply;
  } else {
    accumulatedDelay += delayMinutesToApply;
  }

  for (const row of rows) {
    if (row.status === "completed") {
      continue;
    }

    const nextEstimated = addMinutesToTime(row.planned_time, accumulatedDelay);

    await client.query(
      `
      UPDATE weekly_sale_route_points
      SET estimated_time = $2,
          updated_at = NOW()
      WHERE id = $1
      `,
      [row.id, nextEstimated]
    );
  }
}