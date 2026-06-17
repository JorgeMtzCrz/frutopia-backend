import dotenv from "dotenv";

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL,
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
};

if (!env.databaseUrl) {
  throw new Error("DATABASE_URL is required");
}