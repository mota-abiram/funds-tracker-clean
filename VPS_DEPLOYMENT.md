# Example Agency Funds Tracker: VPS Deployment & Cron Guide

This guide walks you through deploying **Funds Tracker (SpendFlow)** on your Linux VPS (Ubuntu/Debian) with **Crons**, **PM2**, and **Nginx Reverse Proxy** for `https://spendflow.example.com`.

---

## 1. Quick Server Prerequisites

Log in to your VPS via SSH and install Node.js 20+, PM2, and Nginx:
```bash
# Update server
sudo apt update && sudo apt upgrade -y

# Install Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs nginx unzip git certbot python3-certbot-nginx

# Install PM2 globally
sudo npm install -g pm2
```

---

## 2. Unzip & Install Dependencies

```bash
# Create directory (e.g. /var/www/FundsTracker)
sudo mkdir -p /var/www/FundsTracker
sudo chown -R $USER:$USER /var/www/FundsTracker

# Move and unzip FundsTracker.zip
unzip FundsTracker.zip -d /var/www/FundsTracker
cd /var/www/FundsTracker

# Make cron runner executable
chmod +x scripts/run-cron.sh

# Install dependencies and build frontend
npm install
npm --prefix frontend install
npm --prefix frontend run build
```

---

## 3. Verify Environment Secrets

All credentials are already loaded in `.env` and `frontend/.env`:
* Supabase credentials & Anon Key
* Google Ads MCC API credentials & Developer Token
* Zoho ZeptoMail API Token & sender settings
* Production Domain: `https://spendflow.example.com`
* Public REST API Key: `FUNDS_TRACKER_API_KEY`

---

## 4. Setup Linux Crons (Replaces GitHub Actions)

To set up recurring sync and reports:

1. **Set Server Timezone to IST (Recommended)**:
   ```bash
   sudo timedatectl set-timezone Asia/Kolkata
   ```

2. **Install Crontab**:
   ```bash
   crontab -e
   ```
   Paste the following entries (adjust path if different):
   ```cron
   # 1. Sync Ad Spend from Google Ads & Meta Ads every 3 hours
   0 */3 * * * /var/www/FundsTracker/scripts/run-cron.sh sync

   # 2. Send Daily Morning Executive Digest at 9:00 AM IST
   0 9 * * * /var/www/FundsTracker/scripts/run-cron.sh daily

   # 3. Send Monthly Performance Reports & PDFs at 8:00 PM IST (30th of month / Feb 28th)
   0 20 28,30 * * /var/www/FundsTracker/scripts/run-cron.sh monthly
   ```

3. **Check Cron Logs**:
   ```bash
   tail -f /var/www/FundsTracker/logs/sync.log
   tail -f /var/www/FundsTracker/logs/reports.log
   ```

---

## 5. Start Background Services with PM2

Run the REST API and the Frontend dashboard continuously:
```bash
cd /var/www/FundsTracker
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

To view running processes:
```bash
pm2 status
pm2 logs
```

---

## 6. Configure Nginx & SSL for `spendflow.example.com`

Create an Nginx server block:
```bash
sudo nano /etc/nginx/sites-available/spendflow.example.com
```

Paste the following configuration:
```nginx
server {
    server_name spendflow.example.com;

    # 1. Hide Server Version Information (OWASP Low Risk)
    server_tokens off;

    # 2. Security Headers (OWASP Medium & Low Risk Remediation)
    # Anti-clickjacking protection
    add_header X-Frame-Options "DENY" always;

    # MIME-sniffing protection
    add_header X-Content-Type-Options "nosniff" always;

    # Strict Transport Security (HSTS)
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;

    # Referrer & Permissions Policy
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;

    # Content Security Policy (CSP)
    add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://* http://*; connect-src 'self' https://your-project-ref.supabase.co wss://your-project-ref.supabase.co https://api.zeptomail.in https://api.zeptomail.com https://graph.facebook.com https://googleads.googleapis.com https://accounts.google.com; frame-src 'self' https://accounts.google.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self';" always;

    # Frontend Dashboard (Static Build)
    location / {
        root /var/www/FundsTracker/frontend/dist;
        index index.html;
        try_files $uri $uri/ /index.html;
    }

    # Cache-control for robots.txt (OWASP Informational Note)
    location = /robots.txt {
        root /var/www/FundsTracker/frontend/dist;
        add_header Cache-Control "public, max-age=86400";
        access_log off;
    }

    # Public REST API Proxy (/api/v1/* -> Port 4000)
    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_hide_header X-Powered-By;
    }
}
```

Enable the site and test Nginx:
```bash
sudo ln -s /etc/nginx/sites-available/spendflow.example.com /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

Obtain a free SSL Certificate via Let's Encrypt:
```bash
sudo certbot --nginx -d spendflow.example.com
```

---

## 7. Useful Operational Commands on VPS

| Action | Command |
| :--- | :--- |
| **Run Manual Platform Sync** | `node scripts/sync-all-supabase.mjs` |
| **Send Daily Digest Report** | `node scripts/send-scheduled-reports.mjs daily` |
| **Send Monthly Client Reports** | `node scripts/send-scheduled-reports.mjs monthly` |
| **Check PM2 Status** | `pm2 status` |
| **Restart Services** | `pm2 restart all` |
| **View Live API Logs** | `pm2 logs spendflow-api` |
| **View Cron Logs** | `cat /var/www/FundsTracker/logs/sync.log` |
