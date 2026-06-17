import { Router } from "express";
import { query, pool } from "../config/db.js";
import { diffMinutesBetweenTimes } from "../utils/routeTiming.js";
import { buildPublicTrackingBySlug } from "../services/buildPublicTracking.js";
import { emitTrackingUpdate } from "../socket.js";

export const weeklySalesRouter = Router();

async function emitSaleTrackingUpdateBySaleId(weeklySaleId) {
  const saleResult = await query(
    `
    SELECT public_tracking_slug
    FROM weekly_sales
    WHERE id = $1
    LIMIT 1
    `,
    [weeklySaleId]
  );

  if (saleResult.rows.length === 0) return;

  const slug = saleResult.rows[0].public_tracking_slug;
  if (!slug) return;

  const tracking = await buildPublicTrackingBySlug(slug);
  if (!tracking) return;

  emitTrackingUpdate(slug, tracking);
}

weeklySalesRouter.get("/", async (_req, res) => {
  try {
    const result = await query(
      `
      SELECT id, name, sale_date, status, public_tracking_slug, created_at, updated_at
      FROM weekly_sales
      ORDER BY sale_date DESC
      `
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching weekly sales" });
  }
});

weeklySalesRouter.post("/", async (req, res) => {
  try {
    const { name, saleDate, publicTrackingSlug } = req.body;

    if (!name || !saleDate || !publicTrackingSlug) {
      return res.status(400).json({
        message: "name, saleDate and publicTrackingSlug are required",
      });
    }

    const result = await query(
      `
      INSERT INTO weekly_sales (name, sale_date, public_tracking_slug)
      VALUES ($1, $2, $3)
      RETURNING id, name, sale_date, status, public_tracking_slug, created_at, updated_at
      `,
      [name.trim(), saleDate, publicTrackingSlug.trim()]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error creating weekly sale" });
  }
});

weeklySalesRouter.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, saleDate, status, publicTrackingSlug } = req.body;

    const result = await query(
      `
      UPDATE weekly_sales
      SET
        name = COALESCE($2, name),
        sale_date = COALESCE($3, sale_date),
        status = COALESCE($4, status),
        public_tracking_slug = COALESCE($5, public_tracking_slug),
        updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, sale_date, status, public_tracking_slug, created_at, updated_at
      `,
      [id, name?.trim() || null, saleDate || null, status || null, publicTrackingSlug?.trim() || null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating weekly sale" });
  }
});

weeklySalesRouter.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      `
      DELETE FROM weekly_sales
      WHERE id = $1
      RETURNING id
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting weekly sale" });
  }
});

weeklySalesRouter.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const saleResult = await query(
      `
      SELECT id, name, sale_date, status, public_tracking_slug, created_at, updated_at
      FROM weekly_sales
      WHERE id = $1
      `,
      [id]
    );

    if (saleResult.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale not found" });
    }

    const productsResult = await query(
      `
      SELECT wsp.id, wsp.weekly_sale_id, wsp.product_id, wsp.display_name, wsp.price,
             wsp.unit_type, wsp.sort_order, wsp.is_active,
             p.name AS base_product_name
      FROM weekly_sale_products wsp
      LEFT JOIN products p ON p.id = wsp.product_id
      WHERE wsp.weekly_sale_id = $1
      ORDER BY wsp.sort_order ASC, wsp.display_name ASC
      `,
      [id]
    );

    const routeResult = await query(
      `
      SELECT wsrp.id, wsrp.weekly_sale_id, wsrp.route_point_id, wsrp.sort_order,
             wsrp.planned_time, wsrp.estimated_time, wsrp.actual_arrival_time,
             wsrp.actual_departure_time, wsrp.status,
             rp.name AS route_point_name, rp.address
      FROM weekly_sale_route_points wsrp
      INNER JOIN route_points rp ON rp.id = wsrp.route_point_id
      WHERE wsrp.weekly_sale_id = $1
      ORDER BY wsrp.sort_order ASC
      `,
      [id]
    );

    res.json({
      ...saleResult.rows[0],
      products: productsResult.rows,
      routePoints: routeResult.rows,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching weekly sale detail" });
  }
});

weeklySalesRouter.post("/:id/products", async (req, res) => {
  try {
    const { id } = req.params;
    const { productId, displayName, price, unitType, sortOrder = 0 } = req.body;

    if (!productId || !displayName || price == null || !unitType) {
      return res.status(400).json({
        message: "productId, displayName, price and unitType are required",
      });
    }

    const result = await query(
      `
      INSERT INTO weekly_sale_products (
        weekly_sale_id, product_id, display_name, price, unit_type, sort_order
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, weekly_sale_id, product_id, display_name, price, unit_type, sort_order, is_active
      `,
      [id, productId, displayName.trim(), price, unitType.trim(), sortOrder]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error adding weekly sale product" });
  }
});

weeklySalesRouter.put("/:id/products/:weeklySaleProductId", async (req, res) => {
  try {
    const { id, weeklySaleProductId } = req.params;
    const { displayName, price, unitType, sortOrder, isActive } = req.body;

    const result = await query(
      `
      UPDATE weekly_sale_products
      SET
        display_name = COALESCE($3, display_name),
        price = COALESCE($4, price),
        unit_type = COALESCE($5, unit_type),
        sort_order = COALESCE($6, sort_order),
        is_active = COALESCE($7, is_active),
        updated_at = NOW()
      WHERE id = $1
      AND weekly_sale_id = $2
      RETURNING id, weekly_sale_id, product_id, display_name, price, unit_type, sort_order, is_active
      `,
      [
        weeklySaleProductId,
        id,
        displayName?.trim() || null,
        price ?? null,
        unitType?.trim() || null,
        sortOrder ?? null,
        typeof isActive === "boolean" ? isActive : null,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale product not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating weekly sale product" });
  }
});

weeklySalesRouter.delete("/:id/products/:weeklySaleProductId", async (req, res) => {
  try {
    const { id, weeklySaleProductId } = req.params;

    const ordersUsage = await query(
      `
      SELECT COUNT(*)::int AS count
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE o.weekly_sale_id = $1
      AND oi.product_id = (
        SELECT product_id
        FROM weekly_sale_products
        WHERE id = $2
        AND weekly_sale_id = $1
      )
      `,
      [id, weeklySaleProductId]
    );

    if (ordersUsage.rows[0].count > 0) {
      return res.status(400).json({
        message: "No se puede eliminar porque ya existen pedidos usando ese producto en esta venta",
      });
    }

    const result = await query(
      `
      DELETE FROM weekly_sale_products
      WHERE id = $1
      AND weekly_sale_id = $2
      RETURNING id
      `,
      [weeklySaleProductId, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale product not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting weekly sale product" });
  }
});

weeklySalesRouter.post("/:id/route-points", async (req, res) => {
  try {
    const { id } = req.params;
    const { routePointId, sortOrder, plannedTime, estimatedTime } = req.body;

    if (!routePointId || sortOrder == null || !plannedTime || !estimatedTime) {
      return res.status(400).json({
        message: "routePointId, sortOrder, plannedTime and estimatedTime are required",
      });
    }

    const result = await query(
      `
      INSERT INTO weekly_sale_route_points (
        weekly_sale_id, route_point_id, sort_order, planned_time, estimated_time
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
      `,
      [id, routePointId, sortOrder, plannedTime, estimatedTime]
    );

    await emitSaleTrackingUpdateBySaleId(id);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error adding route point to weekly sale" });
  }
});

weeklySalesRouter.put("/:id/route-points/:weeklySaleRoutePointId", async (req, res) => {
  try {
    const { id, weeklySaleRoutePointId } = req.params;
    const { sortOrder, plannedTime, estimatedTime, status } = req.body;

    const result = await query(
      `
      UPDATE weekly_sale_route_points
      SET
        sort_order = COALESCE($3, sort_order),
        planned_time = COALESCE($4, planned_time),
        estimated_time = COALESCE($5, estimated_time),
        status = COALESCE($6, status),
        updated_at = NOW()
      WHERE id = $1
      AND weekly_sale_id = $2
      RETURNING *
      `,
      [weeklySaleRoutePointId, id, sortOrder ?? null, plannedTime || null, estimatedTime || null, status || null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale route point not found" });
    }

    await emitSaleTrackingUpdateBySaleId(id);

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating weekly sale route point" });
  }
});

weeklySalesRouter.delete("/:id/route-points/:weeklySaleRoutePointId", async (req, res) => {
  try {
    const { id, weeklySaleRoutePointId } = req.params;

    const ordersUsage = await query(
      `
      SELECT COUNT(*)::int AS count
      FROM orders
      WHERE weekly_sale_id = $1
      AND route_point_id = (
        SELECT route_point_id
        FROM weekly_sale_route_points
        WHERE id = $2
        AND weekly_sale_id = $1
      )
      `,
      [id, weeklySaleRoutePointId]
    );

    if (ordersUsage.rows[0].count > 0) {
      return res.status(400).json({
        message: "No se puede eliminar porque ya existen pedidos asignados a ese punto en esta venta",
      });
    }

    const result = await query(
      `
      DELETE FROM weekly_sale_route_points
      WHERE id = $1
      AND weekly_sale_id = $2
      RETURNING id
      `,
      [weeklySaleRoutePointId, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale route point not found" });
    }

    await emitSaleTrackingUpdateBySaleId(id);

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting weekly sale route point" });
  }
});

weeklySalesRouter.get("/:id/orders-by-route", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      `
      SELECT
        rp.id AS route_point_id,
        rp.name AS route_point_name,
        o.id AS order_id,
        o.status,
        c.name AS customer_name,
        o.total,
        json_agg(
          json_build_object(
            'id', oi.id,
            'productName', oi.product_name_snapshot,
            'quantity', oi.quantity,
            'unitType', oi.unit_type,
            'unitPrice', oi.unit_price,
            'totalPrice', oi.total_price
          )
          ORDER BY oi.created_at ASC
        ) AS items
      FROM orders o
      LEFT JOIN customers c ON c.id = o.customer_id
      LEFT JOIN route_points rp ON rp.id = o.route_point_id
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.weekly_sale_id = $1
      AND o.status != 'cancelled'
      GROUP BY rp.id, rp.name, o.id, o.status, c.name, o.total
      ORDER BY rp.name ASC, c.name ASC
      `,
      [id]
    );

    const grouped = result.rows.reduce((acc, row) => {
      const existing = acc.find((group) => group.routePointId === row.route_point_id);

      const order = {
        orderId: row.order_id,
        customerName: row.customer_name,
        status: row.status,
        total: row.total,
        items: row.items,
      };

      if (existing) {
        existing.orders.push(order);
      } else {
        acc.push({
          routePointId: row.route_point_id,
          routePointName: row.route_point_name,
          orders: [order],
        });
      }

      return acc;
    }, []);

    res.json(grouped);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching orders by route" });
  }
});

weeklySalesRouter.get("/:id/route-operation", async (req, res) => {
  try {
    const { id } = req.params;

    const saleResult = await query(
      `
      SELECT id, name, sale_date, status, public_tracking_slug
      FROM weekly_sales
      WHERE id = $1
      `,
      [id]
    );

    if (saleResult.rows.length === 0) {
      return res.status(404).json({ message: "Weekly sale not found" });
    }

    const routeResult = await query(
      `
      SELECT
        wsrp.id,
        wsrp.weekly_sale_id,
        wsrp.route_point_id,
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
      [id]
    );

    const logsResult = await query(
      `
      SELECT id, weekly_sale_route_point_id, status, delay_minutes, notes, created_at
      FROM route_status_logs
      WHERE weekly_sale_id = $1
      ORDER BY created_at DESC
      LIMIT 20
      `,
      [id]
    );

    const currentPoint = routeResult.rows.find((row) => row.status === "current") || null;
    const nextPoint = routeResult.rows.find((row) => row.status === "pending") || null;

    const totalDelayResult = await query(
      `
      SELECT COALESCE(SUM(delay_minutes), 0) AS total_delay
      FROM route_status_logs
      WHERE weekly_sale_id = $1
      `,
      [id]
    );

    res.json({
      sale: saleResult.rows[0],
      currentPoint,
      nextPoint,
      totalDelayMinutes: Number(totalDelayResult.rows[0].total_delay || 0),
      routePoints: routeResult.rows,
      recentLogs: logsResult.rows,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching route operation" });
  }
});

weeklySalesRouter.post("/:id/route-operation/start", async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;

    await client.query("BEGIN");

    const firstPointResult = await client.query(
      `
      SELECT id
      FROM weekly_sale_route_points
      WHERE weekly_sale_id = $1
      ORDER BY sort_order ASC
      LIMIT 1
      `,
      [id]
    );

    if (firstPointResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "No route points found for this sale" });
    }

    const firstPointId = firstPointResult.rows[0].id;

    await client.query(
      `
      UPDATE weekly_sales
      SET status = 'in_progress',
          updated_at = NOW()
      WHERE id = $1
      `,
      [id]
    );

    await client.query(
      `
      UPDATE weekly_sale_route_points
      SET status = CASE WHEN id = $2 THEN 'current' ELSE status END,
          actual_arrival_time = CASE WHEN id = $2 THEN NOW() ELSE actual_arrival_time END,
          updated_at = NOW()
      WHERE weekly_sale_id = $1
      `,
      [id, firstPointId]
    );

    await client.query(
      `
      INSERT INTO route_status_logs (
        weekly_sale_id,
        weekly_sale_route_point_id,
        status,
        delay_minutes,
        notes
      )
      VALUES ($1, $2, 'arrived', 0, 'Inicio de ruta')
      `,
      [id, firstPointId]
    );

    await client.query("COMMIT");
    await emitSaleTrackingUpdateBySaleId(id);

    res.status(201).json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error starting route" });
  } finally {
    client.release();
  }
});

weeklySalesRouter.post("/:id/route-operation/advance", async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const { currentRoutePointId } = req.body;

    if (!currentRoutePointId) {
      return res.status(400).json({ message: "currentRoutePointId is required" });
    }

    await client.query("BEGIN");

    const currentResult = await client.query(
      `
      SELECT id, sort_order
      FROM weekly_sale_route_points
      WHERE id = $1
      AND weekly_sale_id = $2
      LIMIT 1
      `,
      [currentRoutePointId, id]
    );

    if (currentResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Current route point not found" });
    }

    const currentPoint = currentResult.rows[0];

    const nextResult = await client.query(
      `
      SELECT id
      FROM weekly_sale_route_points
      WHERE weekly_sale_id = $1
      AND sort_order > $2
      ORDER BY sort_order ASC
      LIMIT 1
      `,
      [id, currentPoint.sort_order]
    );

    await client.query(
      `
      UPDATE weekly_sale_route_points
      SET status = 'completed',
          actual_departure_time = NOW(),
          updated_at = NOW()
      WHERE id = $1
      `,
      [currentRoutePointId]
    );

    await client.query(
      `
      INSERT INTO route_status_logs (
        weekly_sale_id,
        weekly_sale_route_point_id,
        status,
        delay_minutes,
        notes
      )
      VALUES ($1, $2, 'completed', 0, 'Punto completado')
      `,
      [id, currentRoutePointId]
    );

    if (nextResult.rows.length > 0) {
      const nextPointId = nextResult.rows[0].id;

      await client.query(
        `
        UPDATE weekly_sale_route_points
        SET status = 'current',
            actual_arrival_time = NOW(),
            updated_at = NOW()
        WHERE id = $1
        `,
        [nextPointId]
      );

      await client.query(
        `
        INSERT INTO route_status_logs (
          weekly_sale_id,
          weekly_sale_route_point_id,
          status,
          delay_minutes,
          notes
        )
        VALUES ($1, $2, 'arrived', 0, 'Llegada al siguiente punto')
        `,
        [id, nextPointId]
      );
    } else {
      await client.query(
        `
        UPDATE weekly_sales
        SET status = 'finished',
            updated_at = NOW()
        WHERE id = $1
        `,
        [id]
      );
    }

    await client.query("COMMIT");
    await emitSaleTrackingUpdateBySaleId(id);

    res.status(201).json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error advancing route" });
  } finally {
    client.release();
  }
});

weeklySalesRouter.post("/:id/route-operation/delay", async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const { routePointId, delayMinutes, notes = "" } = req.body;

    if (!routePointId || delayMinutes == null) {
      return res.status(400).json({
        message: "routePointId and delayMinutes are required",
      });
    }

    await client.query("BEGIN");

    await client.query(
      `
      INSERT INTO route_status_logs (
        weekly_sale_id,
        weekly_sale_route_point_id,
        status,
        delay_minutes,
        notes
      )
      VALUES ($1, $2, 'delay_added', $3, $4)
      `,
      [id, routePointId, Number(delayMinutes), notes]
    );

    const pendingAndCurrentPoints = await client.query(
      `
      SELECT id
      FROM weekly_sale_route_points
      WHERE weekly_sale_id = $1
      AND status IN ('pending', 'current')
      ORDER BY sort_order ASC
      `,
      [id]
    );

    for (const point of pendingAndCurrentPoints.rows) {
      await client.query(
        `
        UPDATE weekly_sale_route_points
        SET estimated_time = (
          estimated_time + ($2 || ' minutes')::interval
        )::time,
            updated_at = NOW()
        WHERE id = $1
        `,
        [point.id, Number(delayMinutes)]
      );
    }

    await client.query("COMMIT");
    await emitSaleTrackingUpdateBySaleId(id);

    res.status(201).json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error adding route delay" });
  } finally {
    client.release();
  }
});

weeklySalesRouter.post("/:id/route-operation/arrive", async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const { routePointId } = req.body;

    if (!routePointId) {
      return res.status(400).json({ message: "routePointId is required" });
    }

    await client.query("BEGIN");

    const pointResult = await client.query(
      `
      SELECT id, planned_time
      FROM weekly_sale_route_points
      WHERE id = $1
      AND weekly_sale_id = $2
      LIMIT 1
      `,
      [routePointId, id]
    );

    if (pointResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Route point not found" });
    }

    const point = pointResult.rows[0];

    await client.query(
      `
      UPDATE weekly_sale_route_points
      SET status = 'current',
          actual_arrival_time = NOW(),
          updated_at = NOW()
      WHERE id = $1
      `,
      [routePointId]
    );

    const nowTimeResult = await client.query(`SELECT NOW()::time AS now_time`);
    const nowTime = nowTimeResult.rows[0].now_time;
    const delay = Math.max(0, diffMinutesBetweenTimes(point.planned_time, nowTime));

    await client.query(
      `
      INSERT INTO route_status_logs (
        weekly_sale_id,
        weekly_sale_route_point_id,
        status,
        delay_minutes,
        notes
      )
      VALUES ($1, $2, 'arrived', $3, 'Llegada manual')
      `,
      [id, routePointId, delay]
    );

    if (delay > 0) {
      const pendingAndCurrentPoints = await client.query(
        `
        SELECT id
        FROM weekly_sale_route_points
        WHERE weekly_sale_id = $1
        AND status IN ('pending', 'current')
        ORDER BY sort_order ASC
        `,
        [id]
      );

      for (const row of pendingAndCurrentPoints.rows) {
        await client.query(
          `
          UPDATE weekly_sale_route_points
          SET estimated_time = (
            estimated_time + ($2 || ' minutes')::interval
          )::time,
              updated_at = NOW()
          WHERE id = $1
          `,
          [row.id, delay]
        );
      }
    }

    await client.query("COMMIT");
    await emitSaleTrackingUpdateBySaleId(id);

    res.status(201).json({ ok: true, delayMinutes: delay });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error marking arrival" });
  } finally {
    client.release();
  }
});