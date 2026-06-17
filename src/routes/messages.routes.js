import { Router } from "express";
import { query, pool } from "../config/db.js";
import { parseOrderMessage } from "../utils/parseOrderMessage.js";

export const messagesRouter = Router();

messagesRouter.get("/weekly-sale/:weeklySaleId", async (req, res) => {
  try {
    const { weeklySaleId } = req.params;

    const result = await query(
      `
      SELECT
        im.id,
        im.weekly_sale_id,
        im.raw_text,
        im.sender_name,
        im.sender_phone,
        im.received_at,
        im.parse_status,
        im.parsed_payload,
        im.created_at,
        o.id AS order_id
      FROM incoming_messages im
      LEFT JOIN orders o ON o.incoming_message_id = im.id
      WHERE im.weekly_sale_id = $1
      ORDER BY im.received_at DESC, im.created_at DESC
      `,
      [weeklySaleId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching incoming messages" });
  }
});

messagesRouter.get("/:messageId", async (req, res) => {
  try {
    const { messageId } = req.params;

    const result = await query(
      `
      SELECT
        im.id,
        im.weekly_sale_id,
        im.raw_text,
        im.sender_name,
        im.sender_phone,
        im.received_at,
        im.parse_status,
        im.parsed_payload,
        im.created_at,
        o.id AS order_id
      FROM incoming_messages im
      LEFT JOIN orders o ON o.incoming_message_id = im.id
      WHERE im.id = $1
      LIMIT 1
      `,
      [messageId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Incoming message not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching incoming message detail" });
  }
});

messagesRouter.post("/parse", async (req, res) => {
  try {
    const { weeklySaleId, rawText, senderName = null, senderPhone = null } = req.body;

    if (!weeklySaleId || !rawText?.trim()) {
      return res.status(400).json({
        message: "weeklySaleId and rawText are required",
      });
    }

    const weeklyProductsResult = await query(
      `
      SELECT
        wsp.id,
        wsp.weekly_sale_id,
        wsp.product_id,
        wsp.display_name,
        wsp.price,
        wsp.unit_type,
        COALESCE(
          json_agg(DISTINCT p.name) FILTER (WHERE p.name IS NOT NULL),
          '[]'
        ) AS aliases
      FROM weekly_sale_products wsp
      INNER JOIN products p ON p.id = wsp.product_id
      WHERE wsp.weekly_sale_id = $1
      GROUP BY wsp.id
      ORDER BY wsp.sort_order ASC, wsp.display_name ASC
      `,
      [weeklySaleId]
    );

    const routePointsResult = await query(
      `
      SELECT
        rp.id,
        rp.name,
        COALESCE(
          json_agg(DISTINCT rpa.alias) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'
        ) AS aliases
      FROM weekly_sale_route_points wsrp
      INNER JOIN route_points rp ON rp.id = wsrp.route_point_id
      LEFT JOIN route_point_aliases rpa ON rpa.route_point_id = rp.id
      WHERE wsrp.weekly_sale_id = $1
      GROUP BY rp.id
      ORDER BY rp.name ASC
      `,
      [weeklySaleId]
    );

    const parsed = parseOrderMessage({
      rawText,
      weeklyProducts: weeklyProductsResult.rows,
      routePoints: routePointsResult.rows,
    });

    const parsedPayload = {
      customerName: parsed.customerName || "",
      customerPhone: senderPhone || "",
      routePointId: parsed.routePoint?.id || "",
      routePointName: parsed.routePoint?.name || "",
      notes: "",
      items: parsed.items.map((item) => ({
        productId: item.productId || null,
        productName: item.productName,
        quantity: item.quantity,
        unitType: item.unitType,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
        notes: "",
        sourceLine: item.sourceLine || "",
      })),
      subtotal: parsed.subtotal,
      total: parsed.total,
      parseStatus: parsed.parseStatus,
    };

    const incomingMessageResult = await query(
      `
      INSERT INTO incoming_messages (
        weekly_sale_id,
        raw_text,
        sender_name,
        sender_phone,
        parse_status,
        parsed_payload
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      RETURNING id, weekly_sale_id, raw_text, sender_name, sender_phone, parse_status, parsed_payload, received_at
      `,
      [
        weeklySaleId,
        rawText.trim(),
        senderName,
        senderPhone,
        parsed.parseStatus,
        JSON.stringify(parsedPayload),
      ]
    );

    res.status(201).json({
      messageRecord: incomingMessageResult.rows[0],
      parsed,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error parsing message" });
  }
});

messagesRouter.put("/:messageId/status", async (req, res) => {
  try {
    const { messageId } = req.params;
    const { parseStatus } = req.body;

    if (!parseStatus) {
      return res.status(400).json({ message: "parseStatus is required" });
    }

    const result = await query(
      `
      UPDATE incoming_messages
      SET parse_status = $2
      WHERE id = $1
      RETURNING id, parse_status
      `,
      [messageId, parseStatus]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Incoming message not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating incoming message status" });
  }
});

messagesRouter.put("/:messageId/draft", async (req, res) => {
  try {
    const { messageId } = req.params;
    const {
      customerName = "",
      customerPhone = "",
      routePointId = "",
      routePointName = "",
      notes = "",
      items = [],
      parseStatus = "needs_review",
    } = req.body;

    const subtotal = items.reduce((sum, item) => {
      return sum + Number(item.quantity || 0) * Number(item.unitPrice || 0);
    }, 0);

    const parsedPayload = {
      customerName,
      customerPhone,
      routePointId,
      routePointName,
      notes,
      items: items.map((item) => ({
        productId: item.productId || null,
        productName: item.productName || "",
        quantity: Number(item.quantity || 0),
        unitType: item.unitType || "kg",
        unitPrice: Number(item.unitPrice || 0),
        totalPrice: Number(item.quantity || 0) * Number(item.unitPrice || 0),
        notes: item.notes || "",
        sourceLine: item.sourceLine || "",
      })),
      subtotal,
      total: subtotal,
      parseStatus,
    };

    const result = await query(
      `
      UPDATE incoming_messages
      SET
        sender_name = NULLIF($2, ''),
        sender_phone = NULLIF($3, ''),
        parse_status = $4,
        parsed_payload = $5::jsonb
      WHERE id = $1
      RETURNING id, parse_status, parsed_payload
      `,
      [
        messageId,
        customerName,
        customerPhone,
        parseStatus,
        JSON.stringify(parsedPayload),
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Incoming message not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating incoming message draft" });
  }
});

messagesRouter.delete("/:messageId", async (req, res) => {
  try {
    const { messageId } = req.params;

    const linkedOrder = await query(
      `
      SELECT id
      FROM orders
      WHERE incoming_message_id = $1
      LIMIT 1
      `,
      [messageId]
    );

    if (linkedOrder.rows.length > 0) {
      return res.status(400).json({
        message: "No se puede eliminar el mensaje porque ya tiene un pedido confirmado",
      });
    }

    const result = await query(
      `
      DELETE FROM incoming_messages
      WHERE id = $1
      RETURNING id
      `,
      [messageId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Incoming message not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting incoming message" });
  }
});

messagesRouter.post("/confirm-order", async (req, res) => {
  const client = await pool.connect();

  try {
    const {
      weeklySaleId,
      incomingMessageId,
      customerName,
      customerPhone = null,
      routePointId,
      items,
      notes = "",
    } = req.body;

    if (!weeklySaleId || !incomingMessageId || !customerName || !routePointId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        message: "weeklySaleId, incomingMessageId, customerName, routePointId and items are required",
      });
    }

    await client.query("BEGIN");

    const existingOrder = await client.query(
      `
      SELECT id
      FROM orders
      WHERE incoming_message_id = $1
      LIMIT 1
      `,
      [incomingMessageId]
    );

    if (existingOrder.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        message: "Este mensaje ya fue confirmado como pedido",
      });
    }

    let customerResult = await client.query(
      `
      SELECT id, name, phone
      FROM customers
      WHERE LOWER(name) = LOWER($1)
      LIMIT 1
      `,
      [customerName.trim()]
    );

    let customerId;

    if (customerResult.rows.length > 0) {
      customerId = customerResult.rows[0].id;
    } else {
      const createdCustomerResult = await client.query(
        `
        INSERT INTO customers (name, phone)
        VALUES ($1, $2)
        RETURNING id, name, phone
        `,
        [customerName.trim(), customerPhone]
      );

      customerId = createdCustomerResult.rows[0].id;
    }

    const subtotal = items.reduce((sum, item) => {
      return sum + Number(item.quantity) * Number(item.unitPrice);
    }, 0);

    const orderResult = await client.query(
      `
      INSERT INTO orders (
        weekly_sale_id,
        customer_id,
        route_point_id,
        incoming_message_id,
        status,
        notes,
        subtotal,
        total
      )
      VALUES ($1, $2, $3, $4, 'confirmed', $5, $6, $7)
      RETURNING *
      `,
      [weeklySaleId, customerId, routePointId, incomingMessageId, notes, subtotal, subtotal]
    );

    const order = orderResult.rows[0];

    for (const item of items) {
      const totalPrice = Number(item.quantity) * Number(item.unitPrice);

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
          order.id,
          item.productId || null,
          item.productName,
          item.quantity,
          item.unitType,
          item.unitPrice,
          totalPrice,
          item.notes || null,
        ]
      );
    }

    const finalParsedPayload = {
      customerName,
      customerPhone: customerPhone || "",
      routePointId,
      notes,
      items: items.map((item) => ({
        productId: item.productId || null,
        productName: item.productName,
        quantity: Number(item.quantity),
        unitType: item.unitType,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.quantity) * Number(item.unitPrice),
        notes: item.notes || "",
      })),
      subtotal,
      total: subtotal,
      parseStatus: "confirmed",
      orderId: order.id,
    };

    await client.query(
      `
      UPDATE incoming_messages
      SET
        parse_status = 'confirmed',
        parsed_payload = $2::jsonb
      WHERE id = $1
      `,
      [incomingMessageId, JSON.stringify(finalParsedPayload)]
    );

    await client.query("COMMIT");

    res.status(201).json({
      orderId: order.id,
      subtotal: order.subtotal,
      total: order.total,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error confirming order from message" });
  } finally {
    client.release();
  }
});