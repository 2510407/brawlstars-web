# Deploy to Cloudflare Pages and R2

This project needs 37,107 runtime asset files (about 5.5 GB uncompressed). Pages
cannot host them directly: Pages Free allows 20,000 files, and one asset exceeds
the 25 MiB per-file limit. Keep assets outside Git and Pages, in a private R2
bucket. The Pages Function serves them at the same-origin `/assets/*` URLs.

## 1. Create R2 bucket and upload assets

Create a bucket, for example `brawlstars-game-assets`, in Cloudflare R2.
Generate an R2 API token with **Object Read & Write** scoped to that bucket.
Keep the account ID, access key ID and secret access key private.

On a computer with Node.js 24+, Python 3 and enough disk space:

```sh
git clone https://github.com/2510407/brawlstars-web.git
cd brawlstars-web
npm start
# When the local game starts, stop it with Ctrl+C. Assets remain in web/public/assets.
python -m pip install boto3
export R2_ACCOUNT_ID='YOUR_ACCOUNT_ID'
export R2_ACCESS_KEY_ID='YOUR_ACCESS_KEY_ID'
export R2_SECRET_ACCESS_KEY='YOUR_SECRET_ACCESS_KEY'
export R2_BUCKET='brawlstars-game-assets'
python web/tools/upload-r2.py
```

On Windows PowerShell use `$env:VARIABLE='value'` instead of `export`.
The uploader checks each local file against the repository's SHA256 manifest,
skips matching remote objects, and can be rerun after interruption. Do not
commit downloaded assets or credentials.

## 2. Connect GitHub to Cloudflare Pages

Create a Pages project using this repository. Configure:

| Setting | Value |
| --- | --- |
| Root directory | `web` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Build environment variable | `NODE_VERSION=24` |

Do not set `BRAWL_COPY_PUBLIC=1` for Pages. The build must copy
`web/public/_routes.json` but must not copy `web/public/assets`.
The assets directory exists only on the uploader's computer.

Under Pages project **Settings > Bindings > Add > R2 bucket**, bind the bucket
with variable name **GAME_ASSETS**. Configure the binding for production (and
preview if using previews), then redeploy. Upload assets before visiting the
site. Do not put R2 API keys in Pages build variables: the binding does not need
them.

Verify `https://YOUR-PAGES-DOMAIN/assets/game-data.json` returns JSON (rather
than 404 or 503) and open the site's home page. If a URL is absent from the
runtime manifest, it cannot be provided by the bucket; check the browser
network tab for the exact missing key.

## Existing site

The easiest integration is a separate Pages project linked from your site.
If embedding is allowed by your host's frame policy, place the Pages URL in an
iframe. Hosting under a subpath of an existing site requires additional routing
and asset URL changes because the game requests absolute `/assets/*` paths.

The repository's noncommercial license and third-party notices still apply.
This is an independent fan project and not an official Brawl Stars client.
