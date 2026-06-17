import { Router } from "express";
import { query, pool } from "../config/db.js";

export const routePointsRouter = Router();

routePointsRouter.get("/", async (_req, res) => {
  try {
    const result = await query(
      `
      SELECT rp.id, rp.name, rp.address, rp.notes, rp.created_at, rp.updated_at,
        COALESCE(
          json_agg(
            json_build_object(
              'id', rpa.id,
              'alias', rpa.alias
            )
          ) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'
        ) AS aliases
      FROM route_points rp
      LEFT JOIN route_point_aliases rpa
        ON rpa.route_point_id = rp.id
      GROUP BY rp.id
      ORDER BY rp.name ASC
      `
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching route points" });
  }
});

routePointsRouter.post("/", async (req, res) => {
  const client = await pool.connect();

  try {
    const { name, address = null, notes = null, aliases = [] } = req.body;

    if (!name) {
      return res.status(400).json({ message: "name is required" });
    }

    await client.query("BEGIN");

    const routePointResult = await client.query(
      `
      INSERT INTO route_points (name, address, notes)
      VALUES ($1, $2, $3)
      RETURNING id, name, address, notes, created_at, updated_at
      `,
      [name.trim(), address, notes]
    );

    const routePoint = routePointResult.rows[0];

    for (const alias of aliases) {
      if (!alias?.trim()) continue;

      await client.query(
        `
        INSERT INTO route_point_aliases (route_point_id, alias)
        VALUES ($1, $2)
        `,
        [routePoint.id, alias.trim().toLowerCase()]
      );
    }

    await client.query("COMMIT");

    const fullResult = await client.query(
      `
      SELECT rp.id, rp.name, rp.address, rp.notes, rp.created_at, rp.updated_at,
        COALESCE(
          json_agg(
            json_build_object(
              'id', rpa.id,
              'alias', rpa.alias
            )
          ) FILTER (WHERE rpa.id IS NOT NULL),
          '[]'
        ) AS aliases
      FROM route_points rp
      LEFT JOIN route_point_aliases rpa
        ON rpa.route_point_id = rp.id
      WHERE rp.id = $1
      GROUP BY rp.id
      `,
      [routePoint.id]
    );

    res.status(201).json(fullResult.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ message: "Error creating route point" });
  } finally {
    client.release();
  }
});

routePointsRouter.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, address, notes } = req.body;

    const result = await query(
      `
      UPDATE route_points
      SET
        name = COALESCE($2, name),
        address = $3,
        notes = $4,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, address, notes, created_at, updated_at
      `,
      [id, name?.trim() || null, address ?? null, notes ?? null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Route point not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating route point" });
  }
});

routePointsRouter.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const usageResult = await query(
      `
      SELECT COUNT(*)::int AS count
      FROM weekly_sale_route_points
      WHERE route_point_id = $1
      `,
      [id]
    );

    if (usageResult.rows[0].count > 0) {
      return res.status(400).json({
        message: "No se puede eliminar el punto porque ya está usado en rutas semanales",
      });
    }

    const result = await query(
      `
      DELETE FROM route_points
      WHERE id = $1
      RETURNING id
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Route point not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting route point" });
  }
});

routePointsRouter.post("/:id/aliases", async (req, res) => {
  try {
    const { id } = req.params;
    const { alias } = req.body;

    if (!alias?.trim()) {
      return res.status(400).json({ message: "alias is required" });
    }

    const routePointExists = await query(
      `
      SELECT id
      FROM route_points
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );

    if (routePointExists.rows.length === 0) {
      return res.status(404).json({ message: "Route point not found" });
    }

    const result = await query(
      `
      INSERT INTO route_point_aliases (route_point_id, alias)
      VALUES ($1, $2)
      RETURNING id, route_point_id, alias, created_at
      `,
      [id, alias.trim().toLowerCase()]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error creating route point alias" });
  }
});

routePointsRouter.delete("/aliases/:aliasId", async (req, res) => {
  try {
    const { aliasId } = req.params;

    const result = await query(
      `
      DELETE FROM route_point_aliases
      WHERE id = $1
      RETURNING id
      `,
      [aliasId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Alias not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting alias" });
  }
});