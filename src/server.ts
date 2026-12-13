// ─── Server Entry Point ───────────────────────────────────────────────────

import 'dotenv/config';
import { loadEnv } from './infrastructure/config/env.js';
import { createContainer } from './container.js';
import { buildApp } from './app.js';

async function main() {
  const env = loadEnv();
  const container = createContainer(env);

  // Fail fast if the JWT key pair is missing, malformed or mismatched.
  try {
    await container.tokenManager.verifyKeys();
  } catch (err) {
    // Only the generic message is logged: never key material or paths.
    console.error(`[FATAL] ${err instanceof Error ? err.message : 'JWT key verification failed'}`);
    // Never hang or throw before exiting: shutdown gets 5s, then the process exits regardless.
    try {
      await Promise.race([
        container.shutdown(),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch {
      // ignore: exiting anyway
    } finally {
      process.exit(1);
    }
  }

  // Initial snapshot: a failure is logged and the app starts on env config.
  await container.configSnapshot.refresh();
  const stopConfigRefresh = container.configSnapshot.startPeriodicRefresh(env.APPLICATION_CONFIG_REFRESH_SECONDS);

  const app = await buildApp(env, container);
  app.addHook('onClose', async () => {
    stopConfigRefresh();
  });

  // ─── Graceful Shutdown ──────────────────────────────────────────────
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) {
    process.on(signal, async () => {
      app.log.info(`Received ${signal}, shutting down gracefully...`);
      await app.close();
      await container.shutdown();
      process.exit(0);
    });
  }

  // ─── Start ──────────────────────────────────────────────────────────
  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`🚀 Server running at http://${env.HOST}:${env.PORT}`);
    if (env.NODE_ENV !== 'production' || env.ENABLE_SWAGGER) {
      app.log.info(`📚 Swagger UI at http://localhost:${env.PORT}/docs/authentication_api`);
    }
    app.log.info(`🔑 JWKS at http://localhost:${env.PORT}/authentication_api/api/v1/auth/.well-known/jwks.json`);
  } catch (err) {
    app.log.error(err, 'Failed to start server');
    await container.shutdown();
    process.exit(1);
  }
}

// ─── Catch unhandled errors to prevent silent crashes ─────────────────────
process.on('unhandledRejection', () => {
  // Do not serialize arbitrary rejection values: they may contain credentials.
  console.error('[FATAL] Unhandled promise rejection');
  process.exit(1);
});

process.on('uncaughtException', () => {
  console.error('[FATAL] Uncaught exception');
  process.exit(1);
});

main();
