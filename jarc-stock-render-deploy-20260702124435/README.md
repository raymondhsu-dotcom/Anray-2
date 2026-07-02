# Furniture Stock Take

This version can run on one computer as the shared server. Mobile phones on the same Wi-Fi open the server URL and all stock changes save into `data/items.json`.

## Run

```sh
node server.js
```

The server prints:

- HTTP and HTTPS localhost URLs for the computer
- HTTP and HTTPS mobile phone URLs using the computer's Wi-Fi address

Open the HTTPS mobile URL on each phone for barcode camera scanning.

## Login

The first run creates one admin user:

- username: `admin`
- password: `admin123`

Change this before production by running:

```sh
node add-user.js admin "new-secure-password" "Admin" admin
```

Add staff users with:

```sh
node add-user.js staff1 "staff-password" "Staff Name" staff
```

Users are stored in `data/users.json` with salted password hashes. Stock data is blocked unless the user is logged in.

## Domain

Your current domain `jarc.co.za` points to an Apache server at `156.38.128.82`, with DNS hosted by `registerdomain.net.za`. For a permanent setup, create a subdomain such as `stock.jarc.co.za` and point it to the server or hosting service that runs this app.

## Camera Scanning On Phones

The server creates a local HTTPS certificate in `data/certs/` the first time it runs. The first visit on a phone may show a certificate warning because the certificate is only for your local stock-taking server. Accept the warning to continue.

Phone camera access normally requires HTTPS unless the app is opened on `localhost`. For a permanent production setup, deploy this folder to a small HTTPS host with a trusted certificate.

The app uses the browser's built-in `BarcodeDetector` when available. If a phone browser does not support it, the manual barcode field still works with typed barcode numbers or a hardware/Bluetooth scanner.
