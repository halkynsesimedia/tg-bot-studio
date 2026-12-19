## Prepare DNS and the upstream

Create an A record for the server and an AAAA record only if IPv6 works end to end. Route TCP ports `80` and `443` to the proxy and allow SSH from your admin network. Set `APP_URL` to `https://studio.example.com` with your real domain and leave `CORS_ORIGINS` empty for this same-origin setup. Keep Studio on a dedicated hostname so the root dashboard, `/api/*` and `/tma/*` can all reach the same service.

If the proxy runs on the host, use the [Compose loopback mapping](#guide/deploy/docker). If the proxy runs in Docker, join it to Studio's network and target `studio:3000`. You can keep port `3000` private in either setup. Set `TRUST_PROXY=1` for a single proxy. If a CDN sits in front of it, confirm how both proxies rewrite forwarded headers before choosing the correct trust boundary.

## Match the application limits

The proxy limits below are in bytes. Studio applies request method and content-type checks after authentication. Standard JSON is limited to 256 KiB. Login, health and upload controls accept 16 KiB. Signed raw webhook JSON accepts 1 MiB. Configuration requests and binary upload chunks accept 4 MiB. Direct bot imports accept 25 MiB. Legacy scheduler and autoresponder attachment writes allow up to 67,715,244 bytes for base64, including metadata. URL-encoded forms always use the smaller 16 KiB limit. Prefer the streamed chunk API. Keep proxy and application tests together when changing a route. [Caddy body limits](https://caddyserver.com/docs/caddyfile/directives/request_body) · [Nginx request sizes](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)

## Caddy on the host

Install Caddy, make sure it owns ports 80 and 443, and add this site to `/etc/caddy/Caddyfile`. Caddy requests the TLS certificate when public DNS and ingress are working.

```caddy
studio.example.com {
	route {
		@chunks path_regexp chunks (?i)^/api/uploads/[^/]+/chunk/?$
		handle @chunks {
			request_body {
				max_size 4194304
			}
			reverse_proxy 127.0.0.1:3000
		}
		@controls path_regexp controls (?i)^/api/(auth|uploads|health)(/|$)
		handle @controls {
			request_body {
				max_size 16384
			}
			reverse_proxy 127.0.0.1:3000
		}
		@hooks path_regexp hooks (?i)^/api/hooks/[^/]+/[^/]+/?$
		handle @hooks {
			request_body {
				max_size 1048576
			}
			reverse_proxy 127.0.0.1:3000
		}
		@imports path_regexp imports (?i)^/api/bots/[^/]+/import/?$
		handle @imports {
			request_body {
				max_size 26214400
			}
			reverse_proxy 127.0.0.1:3000
		}
		@attachments path_regexp attachments (?i)^/api/bots/[^/]+/(autoresponders|scheduler/posts)(/[^/]+)?/?$
		handle @attachments {
			request_body {
				max_size 67715244
			}
			reverse_proxy 127.0.0.1:3000
		}
		@config path_regexp config (?i)^/api/(templates|bots/[^/]+/(flows|mini-apps|modules|ai-assistant/docs|media|templates))(/|$)
		handle @config {
			request_body {
				max_size 4194304
			}
			reverse_proxy 127.0.0.1:3000
		}
		handle {
			request_body {
				max_size 262144
			}
			reverse_proxy 127.0.0.1:3000
		}
	}
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://studio.example.com/api/health
```

For containerized Caddy substitute `studio:3000` as the upstream and persist Caddy's certificate storage across recreations. See [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) and the [reverse_proxy directive](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

## Nginx on the host

Provision a valid certificate for your hostname first and replace both certificate paths below with the actual files. Put the servers in a config file loaded by Nginx, such as `/etc/nginx/conf.d/studio.conf`. Keep your ACME renewal method and any HTTP challenge location compatible with the redirect.

```nginx
server {
    listen 80;
    server_name studio.example.com;
    return 301 https://studio.example.com$request_uri;
}

server {
    listen 443 ssl;
    server_name studio.example.com;
    ssl_certificate     /etc/letsencrypt/live/studio.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/studio.example.com/privkey.pem;

    client_max_body_size 262144;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_read_timeout 5m;

    location ~* "^/api/uploads/[^/]+/chunk/?$" {
        client_max_body_size 4194304;
        proxy_request_buffering off;
        proxy_pass http://127.0.0.1:3000;
    }
    location ~* "^/api/(auth|uploads|health)(/|$)" {
        client_max_body_size 16384;
        proxy_pass http://127.0.0.1:3000;
    }
    location ~* "^/api/hooks/[^/]+/[^/]+/?$" {
        client_max_body_size 1048576;
        proxy_pass http://127.0.0.1:3000;
    }
    location ~* "^/api/bots/[^/]+/import/?$" {
        client_max_body_size 26214400;
        proxy_pass http://127.0.0.1:3000;
    }
    location ~* "^/api/bots/[^/]+/(autoresponders|scheduler/posts)(/[^/]+)?/?$" {
        client_max_body_size 67715244;
        proxy_pass http://127.0.0.1:3000;
    }
    location ~* "^/api/(templates|bots/[^/]+/(flows|mini-apps|modules|ai-assistant/docs|media|templates))(/|$)" {
        client_max_body_size 4194304;
        proxy_pass http://127.0.0.1:3000;
    }
    location / {
        proxy_pass http://127.0.0.1:3000;
    }
}
```

The forwarding example assumes Nginx faces the client directly. If Nginx receives traffic from a CDN, configure real-IP handling for that CDN's trusted address ranges and keep direct origin access restricted. See the [Nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html).

```bash
sudo nginx -t
sudo systemctl reload nginx
curl -fsS https://studio.example.com/api/health
```

## Check sessions, uploads and streaming

1. Visit the public hostname. Sign in, reload the dashboard and verify the session is retained. Confirm an HTTP-only Secure cookie and check that the login log shows the client IP. HTTPS forwarding or an HTTPS `APP_URL` enables Secure cookies.
2. Try a file upload. Studio accepts up to 512 MiB per file or attachment album and sends 4 MiB chunks. Each intermediary must accept requests of that size. Keep enough request space for regular JSON API calls, too. A `413` before the Studio logs usually indicates a proxy limit.
3. Open Support Desk or Broadcast and inspect the event stream in the browser Network panel. Preserve streaming responses and avoid cache rules for authenticated API responses, event streams or Mini App requests.
4. Launch a published Mini App within Telegram. A working dashboard is only the first check. Confirm its menu button and launch URL both use the public HTTPS hostname.

If you change the hostname, update the runtime environment, recreate the service, and check previously published Mini App URLs, menu buttons, BotFather settings and external webhook integrations.
