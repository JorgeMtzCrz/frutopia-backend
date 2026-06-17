import { Server } from "socket.io";
import { env } from "./config/env.js";

let io;

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl,
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    socket.on("tracking:join", (slug) => {
      if (!slug) return;
      socket.join(`tracking:${slug}`);
    });

    socket.on("tracking:leave", (slug) => {
      if (!slug) return;
      socket.leave(`tracking:${slug}`);
    });
  });

  return io;
}

export function getIo() {
  if (!io) {
    throw new Error("Socket.IO is not initialized");
  }

  return io;
}

export function emitTrackingUpdate(slug, payload) {
  if (!io || !slug) return;
  io.to(`tracking:${slug}`).emit("tracking:update", payload);
}