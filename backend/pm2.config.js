module.exports = {
  apps: [
    {
      name: 'pila-fn',
      script: 'npm run start',
      //      instances: "max",
      autorestart: true,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
