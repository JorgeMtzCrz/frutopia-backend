import http from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { initSocket } from "./socket.js";

const httpServer = http.createServer(app);

initSocket(httpServer);

httpServer.listen(env.port, () => {
  console.log(`Server running on http://localhost:${env.port}`);
});