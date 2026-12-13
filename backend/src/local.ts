import app, { initializeServices } from './server.js';

const PORT = Number(process.env.PORT || 4000);

async function startLocalServer(): Promise<void> {
  try {
    await initializeServices();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(
        `[Express Backend] API running at http://localhost:${PORT}`,
      );
    });
  } catch (error) {
    console.error('[Server Error] Failed to start server:', error);
    process.exit(1);
  }
}

startLocalServer();