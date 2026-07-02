# Deploying To www.jarc.co.za

`www.jarc.co.za` currently points to an Apache-hosted server. This stock app is a Node.js server app, not only static HTML, because it saves stock data and handles user logins.

## Best Domain Choice

Recommended:

```text
stock.jarc.co.za
```

This keeps the private stock app separate from the public website.

If you use:

```text
www.jarc.co.za
```

the app may replace or interfere with the public JARC website.

## Recommended Separate App Host: Render

Render works well for this app because it supports Node.js web services, custom domains, automatic HTTPS certificates, and persistent disks.

The included `render.yaml` creates:

- a Node.js web service named `jarc-stock`
- a persistent disk mounted at `/var/data`
- production mode with Render handling public HTTPS

Render’s Node deployment docs say to create a Web Service and use a Node start command such as `npm start` or `node app.js`. Render’s custom-domain flow is: add the domain in Render, configure DNS at your DNS provider, then verify the domain in Render. Render also creates and renews TLS certificates for custom domains.

## Hosting Steps

1. Put this app folder into a GitHub repository.
2. In Render, create a new Blueprint/Web Service from that repository.
3. Use the included `render.yaml`.
4. Wait for the service to deploy and open its temporary `onrender.com` URL.
5. Confirm the login screen loads.
6. In Render, add the custom domain:

```text
stock.jarc.co.za
```

7. Render will show the exact DNS record value to add.

## Production HTTPS

Do not use the local self-signed certificate from `data/certs/` on the public domain.

For `stock.jarc.co.za`, Render should handle HTTPS and certificate renewal automatically after the custom domain verifies.

## Files To Upload

Upload the app folder, excluding local-only files:

- include `index.html`
- include `styles.css`
- include `app.js`
- include `server.js`
- include `add-user.js`
- include `package.json`
- include `data/items.json`
- include `data/users.json`
- exclude `data/certs/`
- exclude `data/sessions.json`

The server will create `data/sessions.json` automatically.

## Start Command

```sh
npm start
```

or:

```sh
node server.js
```

For production behind Apache or another proxy, usually run the app on an internal port:

```sh
PORT=3000 HTTPS_PORT=3001 node server.js
```

Then proxy the public HTTPS domain to the internal HTTP port.

## Example Apache Reverse Proxy

This is an example only. The hosting provider/server admin must adapt it to the real server.

```apache
<VirtualHost *:443>
  ServerName stock.jarc.co.za

  SSLEngine on
  SSLCertificateFile /path/to/fullchain.pem
  SSLCertificateKeyFile /path/to/privkey.pem

  ProxyPreserveHost On
  ProxyPass / http://127.0.0.1:3000/
  ProxyPassReverse / http://127.0.0.1:3000/
</VirtualHost>
```

## DNS For stock.jarc.co.za

In `registerdomain.net.za` DNS, create the DNS record Render gives you. For most Render subdomains, this will be a CNAME like:

```text
stock  CNAME  <your-render-service>.onrender.com
```

If Render gives an A record instead, use the exact A record Render displays.

Do not change the existing `www.jarc.co.za` record unless you intentionally want to replace the main website.

Your current DNS appears to be managed through:

```text
ns1.s15.registerdomain.net.za
ns2.s15.registerdomain.net.za
```

## Login

Current admin user:

```text
username: admin
password: anray123
```

Add or change users on the production server:

```sh
node add-user.js admin "new-password" "Admin" admin
node add-user.js staff1 "staff-password" "Staff Name" staff
```

## Security Notes

- Change the admin password before public launch.
- Use HTTPS with a trusted certificate.
- Keep `data/users.json` private.
- Keep regular backups of `data/items.json`.
- Do not expose the `data/` folder as static files. The included server blocks it.
