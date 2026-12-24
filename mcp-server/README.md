# Standalone CRM connector (for a VPS)

The same MCP connector as the CRM's built-in `/api/mcp` route (same tools,
same access token rules), packaged to run on its own server. Use it when the
CRM's hosting puts a bot check in front of the site that Claude's servers
can't pass, such as Imunify360's "One moment, please" splash page on shared
cPanel hosting, and the host won't exempt them.

It runs on the VPS and talks to the CRM's MySQL/MariaDB database over the
internet through cPanel's **Remote MySQL**, so requests from Claude never go
through the CRM's hosting at all.

Differences from the built-in route:

- No Google Calendar sync when `create_task` adds a task (that needs the
  CRM's own Google credentials). The task still shows on the CRM's task
  pages straight away.
- It never runs database migrations. The CRM owns the database.

Routes: `POST /mcp/<token>` (or `/mcp` with `Authorization: Bearer
<token>`) for MCP, `GET /health` for a database check, and `POST /deploy`
for the GitHub auto-deploy webhook.

## Setup

These steps assume an Ubuntu VPS (Hostinger's default) and the subdomain
`mcp.gotka.com`. Replace it with yours throughout.

### 1. Let the VPS reach the CRM's database

1. In the CRM's **cPanel → Remote MySQL**, add the VPS's public IP address
   (hPanel shows it on the VPS overview).
2. On the VPS, test the connection, using your cPanel server's hostname
   (cPanel's sidebar shows it under "Server information") or its IP:

   ```
   nc -zv YOUR-CPANEL-SERVER 3306
   ```

   `succeeded` or `open` means it works. A timeout means the host blocks
   outside database access, and this setup can't be used.

### 2. Point a subdomain at the VPS

In the DNS for gotka.com (cPanel → **Zone Editor**, or wherever the domain's
DNS is), add an **A record**: name `mcp`, value the VPS's IP address.

### 3. Install what the server needs

As root on the VPS (hPanel → **Browser terminal**, or SSH):

```
apt update && apt install -y git nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw --force enable
adduser --disabled-password --gecos "" gotka
```

### 4. Get the code

```
su - gotka
git clone -b claude/crm-system-nzd2au https://github.com/ninjaeb/gotech.git
cd gotech
npm ci
exit
```

### 5. Add the settings file

```
cp /home/gotka/gotech/mcp-server/gotka-mcp.env.example /home/gotka/gotka-mcp.env
nano /home/gotka/gotka-mcp.env
chown gotka:gotka /home/gotka/gotka-mcp.env && chmod 600 /home/gotka/gotka-mcp.env
```

Fill in `DATABASE_URL` (the CRM's database name, user and password, with
your cPanel server as the host), a new `MCP_ACCESS_TOKEN` and a
`DEPLOY_WEBHOOK_SECRET`. Make each of the last two with
`openssl rand -hex 32`. Keep this file off GitHub.

Then generate the database client:

```
su - gotka -c 'cd gotech && set -a && . /home/gotka/gotka-mcp.env && npx prisma generate'
```

### 6. Run it as a service

```
cp /home/gotka/gotech/mcp-server/gotka-mcp.service /etc/systemd/system/
echo 'gotka ALL=(root) NOPASSWD: /usr/bin/systemctl restart gotka-mcp' > /etc/sudoers.d/gotka-mcp
chmod 440 /etc/sudoers.d/gotka-mcp
systemctl daemon-reload && systemctl enable --now gotka-mcp
curl -s http://127.0.0.1:8787/health
```

The last line should print `{"ok":true,...}`. If not, `journalctl -u
gotka-mcp -n 50` shows why. The sudoers line lets the auto-deploy restart
this one service and nothing else.

### 7. Add HTTPS

```
cp /home/gotka/gotech/mcp-server/nginx.conf /etc/nginx/sites-available/gotka-mcp
ln -s /etc/nginx/sites-available/gotka-mcp /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d mcp.gotka.com
```

Then `https://mcp.gotka.com/health` should load in a browser.

### 8. GitHub auto-deploy

In GitHub, open **ninjaeb/gotech → Settings → Webhooks → Add webhook**:

- **Payload URL:** `https://mcp.gotka.com/deploy`
- **Content type:** `application/json`
- **Secret:** the `DEPLOY_WEBHOOK_SECRET` from step 5
- **Events:** just the push event

From then on, every push to `DEPLOY_BRANCH` pulls the code, reinstalls
packages if they changed and restarts the service. `mcp-server/deploy.log`
on the VPS records each deploy, and `/health` shows the running commit.
Pushes to other branches are ignored. The repo is public, so the VPS needs
no deploy key to pull.

### 9. Switch the connector in Claude

In Claude's connector settings, change the Gotka CRM connector's URL to
`https://mcp.gotka.com/mcp/<MCP_ACCESS_TOKEN from step 5>`.

Once that works, the CRM's own built-in route can be switched off by
removing `MCP_ACCESS_TOKEN` from the CRM's environment in cPanel.
