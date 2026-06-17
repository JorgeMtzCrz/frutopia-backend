import { Router } from "express";
import { pool, query } from "../config/db.js";

export const ordersRouter = Router();

ordersRouter.get("/weekly-sale/:weeklySaleId", async (req, res) => {
  try {
    const { weeklySaleId } = req.params;

    const result = await query(
      `
      SELECT
        o.id,
        o.weekly_sale_id,
        o.customer_id,
        o.route_point_id,
        o.incoming_message_id,
        o.status,
        o.notes,
        o.subtotal,
        o.total,
        o.created_at,
        o.updated_at,
        c.name AS customer_name,
        c.phone AS customer_phone,
        rp.name AS route_point_name,
        im.raw_text AS raw_message,
        COALESCE(
          json_agg(
            json_build_object(
              'id', oi.id,
              'productId', oi.product_id,
              'productName', oi.product_name_snapshot,
              'quantity', oi.quantity,
              'unitType', oi.unit_type,
              'unitPrice', oi.unit_price,
              'totalPrice', oi.total_price,
              'notes', oi.notes
            )
            ORDER BY oi.created_at ASC
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) AS items
      FROM orders o
      LEFT JOIN customers c ON c.id = o.customer_id
      LEFT JOIN route_points rp ON rp.id = o.route_point_id
      LEFT JOIN incoming_messages im ON im.id = o.incoming_message_id
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.weekly_sale_id = $1
      GROUP BY o.id, c.name, c.phone, rp.name, im.raw_text
      ORDER BY o.created_at DESC
      `,
      [weeklySaleId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching orders" });
  }
});

ordersRouter.get("/:orderId", async (req, res) => {
  try {
    const { orderId } = req.params;

    const result = await query(
      `
      SELECT
        o.id,
        o.weekly_sale_id,
        o.customer_id,
        o.route_point_id,
        o.incoming_message_id,
        o.status,
        o.notes,
        o.subtotal,
        o.total,
        o.created_at,
        o.updated_at,
        c.name AS customer_name,
        c.phone AS customer_phone,
        rp.name AS route_point_name,
        im.raw_text AS raw_message,
        COALESCE(
          json_agg(
            json_build_object(
              'id', oi.id,
              'productId', oi.product_id,
              'productName', oi.product_name_snapshot,
              'quantity', oi.quantity,
              'unitType', oi.unit_type,
              'unitPrice', oi.unit_price,
              'totalPrice', oi.total_price,
              'notes', oi.notes
            )
            ORDER BY oi.created_at ASC
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) AS items
      FROM orders o
      LEFT JOIN customers c ON c.id = o.customer_id
      LEFT JOIN route_points rp ON rp.id = o.route_point_id
      LEFT JOIN incoming_messages im ON im.id = o.incoming_message_id
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.id = $1
      GROUP BY o.id, c.name, c.phone, rp.name, im.raw_text
      `,
      [orderId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching order detail" });
  }
});

ordersRouter.patch("/:orderId/delivery-status", async (req, res) => {
  try {
    const { orderId } = req.params;
    const { delivered } = req.body;

    if (typeof delivered !== "boolean") {
      return res.status(400).json({ message: "delivered must be boolean" });
    }

    const nextStatus = delivered ? "delivered" : "confirmed";

    const result = await query(
      `
      UPDATE orders
      SET status = $2,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id, status, updated_at
      `,
      [orderId, nextStatus]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating delivery status" });
  }
});

ordersRouter.put("/:orderId", async (req, res) => {
  const client = await pool.connect();

  try {
    const { orderId } = req.params;
    const {
      customerName,
      customerPhone = null,
      routePointId,
      status,
      notes = "",
      items = [],
    } = req.body;

    if (!customerName?.trim() || !routePointId || !status || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        message: "customerName, routePointId, status and items are required",
      });
    }

    await client.query("BEGIN");

    const orderResult = await client.query(
      `
      SELECT id, weekly_sale_id, customer_id
      FROM orders
      WHERE id = $1
      LIMIT 1
      `,
      [orderId]
    );

    if (orderResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Order not found" });
    }

    const existingOrder = orderResult.rows[0];

    let customerId = existingOrder.customer_id;

    const existingCustomer = await client.query(
      `
      SELECT id
      FROM customers
      WHERE LOWER(name) = LOWER($1)
      LIMIT 1
      `,
      [customerName.trim()]
    );

    if (existingCustomer.rows.length > 0) {
      customerId = existingCustomer.rows[0].id;

      await client.query(
        `
        UPDATE customers
        SET phone = COALESCE($2, phone),
            updated_at = NOW()
        WHERE id = $1
        `,
        [customerId, customerPhone]
      );
    } else {
      const createdCustomer = await client.query(
        `
        INSERT INTO customers (name, phone)
        VALUES ($1, $2)
        RETURNING id
        `,
        [customerName.trim(), customerPhone]
      );

      customerId = createdCustomer.rows[0].id;
    }

    await client.query(
      `
      DELETE FROM order_items
      WHERE order_id = $1
      `,
      [orderId]
    );

    let subtotal = 0;

    for (const item of items) {
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unitPrice);
      const totalPrice = quantity * unitPrice;
      subtotal += totalPrice;

      await client.query(
        `
        INSERT INTO order_items (
          order_id,
          product_id,
          product_name_snapshot,
          quantity,
          unit_type,
          unit_price,
          total_price,
          notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [
          orderId,
          item.productId || null,
          item.productName,
          quantity,
          item.unitType,
          unitPrice,
          totalPrice,
          item.notes || null,
        ]
      );
    }

    const updatedOrderResult = await client.query(
      `
      UPDATE orders
      SET
        customer_id = $2,
        route_point_id = $3,
        status = $4,
        notes = $5,
        subtotal = $6,
        total = $6,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id, weekly_sale_id, customer_id, route_point_id, status, notes, subtotal, total, updated_at
      `,
      [orderId, customerId, routePointId, status, notes, subtotal]
    );

    await client.query("COMMIT");

    res.json(updatedOrderResult.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error updating order" });
  } finally {
    client.release();
  }
});

ordersRouter.delete("/:orderId", async (req, res) => {
  try {
    const { orderId } = req.params;

    const result = await query(
      `
      DELETE FROM orders
      WHERE id = $1
      RETURNING id
      `,
      [orderId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting order" });
  }
});