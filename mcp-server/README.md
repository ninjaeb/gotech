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

These steps assume an Ubuntu VPS (Hostinger's default), Caddy in front for
HTTPS, and the subdomain `mcp.gotka.com`. Replace it with yours throughout.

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
DNS is), add an **A record**: name `mcp`, value the VPS's IP address. If the
DNS is on Cloudflare, set it to **DNS only** (grey cloud), not proxied.

### 3. Install what the server needs

These steps use **Caddy** as the web server in front of the connector, for
HTTPS. If Caddy already runs on the VPS (`systemctl status caddy`), keep
it: step 7 only adds one block to its config. Don't install nginx alongside
it, since both want ports 80 and 443.

As root on the VPS (hPanel → **Browser terminal**, or SSH):

```
apt update && apt install -y git
node -v
```

If `node -v` prints v20 or newer, skip the next two lines. Otherwise:

```
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
```

Then check that the connector's port, 8787, is free (no output means
free), and add the user it runs as:

```
ss -ltnp | grep ':8787 '
adduser --disabled-password --gecos "" gotka
```

If 8787 is taken, pick another free port and use it for `PORT` in step 5
and in the Caddy block in step 7.

Only if Caddy isn't installed yet: install it from caddyserver.com's
Debian/Ubuntu instructions, and open the firewall for it if ufw is on
(`ufw allow 80,443/tcp`).

### 4. Get the code

```
su - gotka
git clone -b claude/crm-system-nzd2au https://github.com/ninjaeb/gotech.git
cd gotech
npm ci
exit
```

To try a version before it's merged, clone the pull request's branch in
place of `claude/crm-system-nzd2au`, and use that branch for
`DEPLOY_BRANCH` in step 5 too.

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

### 7. Add HTTPS with Caddy

The DNS record from step 2 must be **DNS-only** (on Cloudflare, the grey
cloud, not orange), so Caddy can get the certificate and no bot check sits
in front of the connector.

```
cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F)
cat /home/gotka/gotech/mcp-server/Caddyfile.snippet >> /etc/caddy/Caddyfile
caddy fmt --overwrite /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
```

This only adds a `mcp.gotka.com` block at the end and leaves every other
site in the file as it is. If `caddy validate` complains only about a
missing API token for another site (a Caddy built with a DNS plugin reads
it from its service's environment), `systemctl reload caddy` still checks
the config with that environment and keeps the old config if anything is
wrong. If the reload fails, put the backup back with
`cp /etc/caddy/Caddyfile.bak-<date> /etc/caddy/Caddyfile` and reload again.

Then `https://mcp.gotka.com/health` should load in a browser (the first
visit can take a few seconds while Caddy gets the certificate).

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

In Claude's connector settings, add a custom connector with the URL
`https://mcp.gotka.com/mcp/<MCP_ACCESS_TOKEN from step 5>`: `/mcp/` appears
once, followed by the 64-character token alone (no `MCP_ACCESS_TOKEN=`, no
quote marks). Choose no sign-in (OAuth) and leave extra headers empty; the
token in the URL is the authentication. An existing connector's URL may not
be editable, in which case remove it and add a new one.

Once that works, the CRM's own built-in route can be switched off by
removing `MCP_ACCESS_TOKEN` from the CRM's environment in cPanel.
