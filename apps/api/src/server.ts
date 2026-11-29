import fs from "fs";
import { createApp } from "./app";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { bootstrapPlatformAdmin } from "./lib/bootstrap-admin";
import { logger } from "./lib/logger";

if (env.isProduction) {
  fs.mkdirSync(env.privateStoragePath, { recursive: true });
  fs.accessSync(env.privateStoragePath, fs.constants.W_OK);
  if (env.trustProxy === false) logger.warn("TRUST_PROXY is not set: rate limiting sees every client behind a proxy as one address");
}

const server = createApp().listen(env.port, () => {
  logger.info("API listening", { port: env.port });
  void bootstrapPlatformAdmin().catch((err) => {
    logger.error("admin bootstrap failed", { err });
  });
});

function shutdown() {
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

process.on("unhandledRejection", (err) => logger.error("unhandledRejection", { err }));
process.on("uncaughtException", (err) => {
  logger.error("uncaughtException", { err });
  process.exit(1);
});
