import { createDashboardServer } from "../src/server/app.js";

const { server } = createDashboardServer(
  {
    demo: true,
    password: process.env.DASHBOARD_PASSWORD?.trim() || null,
    listenHost: "127.0.0.1",
    port: 0,
    haUrl: null,
    haToken: null,
    configPath: process.env.DASHBOARD_CONFIG?.trim() || null,
  },
  { clock: false }
);

export default server;
