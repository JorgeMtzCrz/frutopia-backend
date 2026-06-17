import { Router } from "express";
import { buildPublicTrackingBySlug } from "../services/buildPublicTracking.js";

export const publicTrackingRouter = Router();

publicTrackingRouter.get("/:slug", async (req, res) => {
  try {
    const { slug } = req.params;

    const tracking = await buildPublicTrackingBySlug(slug);

    if (!tracking) {
      return res.status(404).json({ message: "Tracking not found" });
    }

    res.json(tracking);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error fetching public tracking" });
  }
});