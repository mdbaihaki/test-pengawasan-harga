// Alternative to systemd: run the API with PM2.
//   cd /opt/fama-dashboard && pm2 start deploy/pm2/ecosystem.config.js
//   pm2 save && pm2 startup        (start again after a reboot)
//   pm2 logs fama-api              (read logs)
//   pm2 restart fama-api           (after a deploy)
// Secrets are NOT written here: export them in the shell PM2 starts from, or
// use `set -a; . /etc/fama-dashboard/api.env; set +a` before `pm2 start`.
module.exports = {
  apps: [
    {
      name: 'fama-api',
      cwd: __dirname + '/../../apps/api',
      script: 'dist/index.js',
      instances: 1, // one process: the query cache and settings file are per process
      autorestart: true,
      restart_delay: 5000,
      max_memory_restart: '400M',
      kill_timeout: 20000,
    },
  ],
};
