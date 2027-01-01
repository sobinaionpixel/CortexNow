// pm2 start deploy/ecosystem.config.cjs
// One instance of each: sign-in state, rate limits and background jobs live in memory.
const path = require('node:path');
const root = path.resolve(__dirname, '..');

module.exports = {
  apps: [
    {
      name: 'cortex-api',
      cwd: path.join(root, 'backend'), // backend/.env is read from here
      script: 'dist/main.js',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production', PORT: 4000 },
      kill_timeout: 15000, // time to finish open requests on restart
    },
    {
      name: 'cortex-web',
      cwd: path.join(root, 'frontend'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3001 -H 127.0.0.1',
      instances: 1,
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
    },
  ],
};
