# Storagent Host Gateway

Each regional host resolves `stor.1oa.com.cn` to itself. The host Nginx service
is the only listener on the public HTTP port. It serves the frontend through the
loopback-only Docker publication at `127.0.0.1:8080` and proxies backend paths:

| Browser path | Target |
| --- | --- |
| `/` | local Docker frontend |
| `/server/local/` | backend on this host (`127.0.0.1:6783`) |
| `/server/bj/` | Beijing backend |
| `/server/tj/` | Tianjin backend |
| `/server/ks/` | Kunshan backend |
| `/server/sz/` | Shenzhen backend |
| `/server/hz/` | Hangzhou backend |
| `/oauth2/` | Local backend OAuth2 endpoints (`127.0.0.1:6783/oauth2/`) |
| `/api/virtual-storage/` | Local backend virtual storage endpoints (`127.0.0.1:6783/api/virtual-storage/`) |

`proxy_pass` routes under `/server/{region}/` include a trailing slash, so Nginx
removes the prefix before forwarding. `/oauth2/` and `/api/virtual-storage/` omit
the trailing slash so external APPS and tenant SDKs can target `https://stor.1oa.com.cn`
directly; non-home regions forward transparently in backend.

## Deployment package

Build the frontend image with the same-origin API candidates, export it as
`/tmp/storagent-frontend-gateway.tar.gz`, and copy this directory's two Nginx
configuration files plus `deploy-gateway.sh` to `/tmp` on the target host. Run
the script as root. It saves the prior container metadata and Nginx directory in
`/opt/storagent-gateway/backups`, preserves the former frontend container under
`storagent-frontend-legacy-20260808`, and rolls back automatically if the new
frontend or Nginx health checks fail.

## HTTPS dual-stack

Production listens on both `:80` and `:443` with the company `*.1oa.com.cn` certificate under `/etc/nginx/ssl/`. Prefer HTTPS for clients; keep HTTP available as a degrade path during migration (no forced redirect / HSTS yet). On Ubuntu nginx 1.24 use `listen 443 ssl http2`, not `http2 on`.
