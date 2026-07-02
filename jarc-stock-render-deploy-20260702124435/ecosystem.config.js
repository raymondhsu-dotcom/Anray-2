module.exports = {
  apps: [
    {
      name: "jarc-stock",
      script: "server.js",
      env: {
        HOST: "127.0.0.1",
        PORT: "3000",
        HTTPS_PORT: "3001",
      },
    },
  ],
};
