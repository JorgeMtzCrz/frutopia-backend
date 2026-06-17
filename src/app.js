import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { healthRouter } from "./routes/health.routes.js";
import { weeklySalesRouter } from "./routes/weeklySales.routes.js";
import { productsRouter } from "./routes/products.routes.js";
import { routePointsRouter } from "./routes/routePoints.routes.js";
import { messagesRouter } from "./routes/messages.routes.js";
import { publicTrackingRouter } from "./routes/publicTracking.routes.js";
import { ordersRouter } from "./routes/orders.routes.js";

export const app = express();

app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
  })
);

app.use(express.json());

app.use("/api/health", healthRouter);
app.use("/api/weekly-sales", weeklySalesRouter);
app.use("/api/products", productsRouter);
app.use("/api/route-points", routePointsRouter);
app.use("/api/messages", messagesRouter);
app.use("/api/public-tracking", publicTrackingRouter);
app.use("/api/orders", ordersRouter);