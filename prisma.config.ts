import "dotenv/config";
import { defineConfig } from "prisma/config";
import { auxiliaryDatabaseUrl, databaseUrl } from "./src/lib/db-config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // prisma generate chạy được lúc vừa cài đặt, trước khi có .env.
    url: process.env.DB_DATABASE || process.env.DATABASE_URL ? databaseUrl() : undefined,
    shadowDatabaseUrl: auxiliaryDatabaseUrl("shadow"),
  },
});
