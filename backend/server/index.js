import { app } from "./app.js";
import { config } from "./config.js";
import { pool } from "./db.js";
import { startPlantWatch } from "./plant-watch.js";

const server = app.listen(config.port, () =>
  console.log(`SUNFLOWER IOT listening on port ${config.port}`),
);
startPlantWatch();

// docker compose stop sends SIGTERM: finish open requests, then close the DB pool.
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => server.close(() => pool.end().then(() => process.exit(0))));
