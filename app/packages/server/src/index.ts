import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = await createApp({ config });

try {
  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(
    `pi-plex server listening on http://${config.HOST}:${config.PORT} (mockMode=${config.MOCK_MODE})`
  );
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
