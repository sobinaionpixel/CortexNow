# Deploying CortexNow to a Hostinger VPS

Ubuntu 24.04, Node 24 (see `.nvmrc`), MySQL 8.4 LTS, Nginx, PM2. Replace `example.com`
with your domain. `app.` serves the frontend, `api.` the backend.

## 1. Server

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx ufw certbot python3-certbot-nginx rclone
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs && sudo npm install -g pm2
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

The backend listens on all interfaces, so the firewall must not open port 4000.

MySQL 8.4: install `mysql-apt-config` from <https://dev.mysql.com/downloads/repo/apt/>,
choose 8.4 LTS, then `sudo apt update && sudo apt install -y mysql-server`.
Under `[mysqld]` in `/etc/mysql/mysql.conf.d/mysqld.cnf` add, then restart MySQL:

```ini
bind-address = 127.0.0.1
mysqlx-bind-address = 127.0.0.1
default-time-zone = '+00:00'
```

## 2. Database and logins

These are database logins, not application users. Generate each password with
`openssl rand -hex 24`. Run in `sudo mysql`:

```sql
CREATE DATABASE cortexnow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cortexnow_migrate'@'127.0.0.1' IDENTIFIED BY '<password 1>';
CREATE USER 'cortexnow_app'@'127.0.0.1'     IDENTIFIED BY '<password 2>';
CREATE USER 'cortexnow_backup'@'127.0.0.1'  IDENTIFIED BY '<password 3>';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES ON cortexnow.* TO 'cortexnow_migrate'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON cortexnow.* TO 'cortexnow_app'@'127.0.0.1';
GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES ON cortexnow.* TO 'cortexnow_backup'@'127.0.0.1';
```

## 3. Application

As a normal (non-root) user. A private repository needs a deploy key.

```bash
sudo mkdir -p /var/www/cortexnow /var/lib/cortexnow/uploads
sudo chown $USER /var/www/cortexnow /var/lib/cortexnow/uploads
git clone https://github.com/sobinaionpixel/CortexNow.git /var/www/cortexnow
cd /var/www/cortexnow/backend
cp .env.example .env && chmod 600 .env && nano .env
npm ci && npx prisma generate && npm run build
```

In `backend/.env` set:

| Variable | Production value |
|---|---|
| `DATABASE_URL` | `mysql://cortexnow_app:<password 2>@127.0.0.1:3306/cortexnow?connection_limit=10` |
| `SHADOW_DATABASE_URL` | empty |
| `JWT_SECRET` | `openssl rand -base64 32` |
| `PAYMENT_GATEWAY_ENCRYPTION_KEY` | a second `openssl rand -base64 32`; never change it afterwards |
| `FRONTEND_URL` | `https://app.example.com` (no trailing slash) |
| `BACKEND_PUBLIC_URL` | `https://api.example.com` |
| `PORT` | `4000` |
| `NODE_ENV` | `production` |
| `UPLOADS_DIR` | `/var/lib/cortexnow/uploads` |

Frontend (the address is built into the pages, so set it before building):

```bash
cd ../frontend
echo 'NEXT_PUBLIC_API_URL=https://api.example.com' > .env.production.local
npm ci && npm run build
```

## 4. Migrations and the Super Admin

From `backend/`, with the migration login for these two commands only:

```bash
read -rs -p 'cortexnow_migrate password: ' MIG; echo
DATABASE_URL="mysql://cortexnow_migrate:$MIG@127.0.0.1:3306/cortexnow" npx prisma migrate deploy
DATABASE_URL="mysql://cortexnow_migrate:$MIG@127.0.0.1:3306/cortexnow" npx prisma migrate status
unset MIG
npm run create:super-admin      # asks for the email and password; works once
```

Never run `prisma migrate dev`, `migrate reset`, `db push` or `npm run db:seed` on the server.

## 5. Start, proxy and HTTPS

Point both DNS records at the server first.

```bash
cd /var/www/cortexnow
pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup   # run the command it prints
pm2 install pm2-logrotate
sudo cp deploy/nginx/cortexnow.conf /etc/nginx/sites-available/cortexnow
sudo nano /etc/nginx/sites-available/cortexnow                      # your domain
sudo ln -s /etc/nginx/sites-available/cortexnow /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d app.example.com -d api.example.com
curl https://api.example.com/health                                 # {"status":"ok"}
```

Point an uptime monitor at `/health`. It returns 503 when the database cannot be reached.

Then sign in and fill Application Settings: company details and GSTIN, invoice prefix
(3 characters at most), bank and UPI, reminder days, and SMTP. For Zoho use
`smtp.zoho.in` (India) or `smtp.zoho.com`, port 465 or 587, an app password, and a
sender address belonging to that account. Send a test email. The invoice, reminder
and receipt templates are already there; review them under Email Templates.

## 6. Backups to Cloudflare R2

In Cloudflare create a **private** bucket and an API token limited to Object Read and
Write on that bucket. Then:

```bash
sudo mkdir -p /etc/cortexnow /var/backups/cortexnow
sudo cp /var/www/cortexnow/deploy/backup/backup.env.example /etc/cortexnow/backup.env
sudo install -m 755 /var/www/cortexnow/deploy/backup/cortex-backup.sh /usr/local/bin/
sudo install -m 755 /var/www/cortexnow/deploy/backup/cortex-restore.sh /usr/local/bin/
sudo rclone config --config /etc/cortexnow/rclone.conf    # name "r2", type s3, provider Cloudflare
printf '[client]\nuser=cortexnow_backup\npassword=<password 3>\nhost=127.0.0.1\n' | sudo tee /etc/cortexnow/backup.my.cnf >/dev/null
sudo chmod 700 /etc/cortexnow /var/backups/cortexnow && sudo chmod 600 /etc/cortexnow/*
sudo /usr/local/bin/cortex-backup.sh                      # run once and check R2
```

Schedule it with `sudo crontab -e` (20:00 UTC is 01:30 India time):

```
0 20 * * * /usr/local/bin/cortex-backup.sh >> /var/log/cortex-backup.log 2>&1
```

- Check the log, or alert on "BACKUP FAILED"; cron does not tell you by itself.
- Backups hold customer data and the SMTP password. An `rclone crypt` remote encrypts
  them before upload; keep its password somewhere other than this server.
- Keep `backend/.env` (both secrets) in a password manager. Without
  `PAYMENT_GATEWAY_ENCRYPTION_KEY`, restored gateway credentials cannot be read.
- Retention: 7 days on the server, 30 days in R2 (`backup.env`).

## 7. Restore

Test it before launch and every few months. Fetch the three files of one night:

```bash
sudo rclone --config /etc/cortexnow/rclone.conf copy r2:cortexnow-backups /root/restore --include '*-<stamp>*'
sudo cortex-restore.sh /root/restore/db-<stamp>.sql.gz cortexnow_restore /root/restore/uploads-<stamp>.tar.gz /root/restore/uploads
sudo mysql -e 'SELECT COUNT(*) FROM cortexnow_restore.invoices'
```

For a real recovery: `pm2 stop cortex-api`, restore into an **empty** `cortexnow`
database (the script refuses one that has tables), copy the uploads into
`/var/lib/cortexnow/uploads`, `pm2 start cortex-api`, then check `/health`.

## 8. Updates

```bash
sudo /usr/local/bin/cortex-backup.sh
cd /var/www/cortexnow && git pull
pm2 stop all                       # a short outage
(cd backend && npm ci && npx prisma generate && npm run build)
(cd frontend && npm ci && npm run build)
# apply new migrations as in section 4
pm2 restart all
```
