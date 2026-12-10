import 'dotenv/config';
import { assertProductionAuthConfig, createApp } from './app.js';
import { logEvent } from './services/logger.js';

// Fail fast when a production deployment would boot without auth, instead of
// silently serving real emergency data to anonymous callers.
assertProductionAuthConfig(process.env);

const port = Number(process.env.PORT) || 3001;
const app = createApp();

app.listen(port, () => {
  logEvent('info', 'server_started', {
    port,
    auth: process.env.API_BEARER_TOKEN ? 'bearer' : 'demo',
    gemini: process.env.GEMINI_API_KEY ? 'configured' : 'fallback',
  });
});
