import { Router } from "express";
import { query } from "../config/db.js";

export const productsRouter = Router();

productsRouter.get("/", async (_req, res) => {
  try {
    const result = await query(
      `
      SELECT id, name, base_unit, is_active, created_at, updated_at
      FROM products
      ORDER BY name ASC
      `
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching products" });
  }
});

productsRouter.post("/", async (req, res) => {
  try {
    const { name, baseUnit } = req.body;

    if (!name || !baseUnit) {
      return res.status(400).json({
        message: "name and baseUnit are required",
      });
    }

    const result = await query(
      `
      INSERT INTO products (name, base_unit)
      VALUES ($1, $2)
      RETURNING id, name, base_unit, is_active, created_at, updated_at
      `,
      [name.trim(), baseUnit.trim()]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error creating product" });
  }
});

productsRouter.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, baseUnit, isActive } = req.body;

    const result = await query(
      `
      UPDATE products
      SET
        name = COALESCE($2, name),
        base_unit = COALESCE($3, base_unit),
        is_active = COALESCE($4, is_active),
        updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, base_unit, is_active, created_at, updated_at
      `,
      [id, name?.trim() || null, baseUnit?.trim() || null, typeof isActive === "boolean" ? isActive : null]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error updating product" });
  }
});

productsRouter.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const usageResult = await query(
      `
      SELECT COUNT(*)::int AS count
      FROM weekly_sale_products
      WHERE product_id = $1
      `,
      [id]
    );

    if (usageResult.rows[0].count > 0) {
      return res.status(400).json({
        message: "No se puede eliminar el producto porque ya está usado en ventas semanales",
      });
    }

    const result = await query(
      `
      DELETE FROM products
      WHERE id = $1
      RETURNING id
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error deleting product" });
  }
});