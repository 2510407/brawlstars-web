# Brawl Stars Web

<table>
  <tr>
    <td width="33%"><a href=".github/screenshots/lobby.png"><img src=".github/screenshots/lobby.png" alt="Lobby" width="100%"></a></td>
    <td width="33%"><a href=".github/screenshots/events.png"><img src=".github/screenshots/events.png" alt="Events" width="100%"></a></td>
    <td width="33%"><a href=".github/screenshots/shop.png"><img src=".github/screenshots/shop.png" alt="Shop" width="100%"></a></td>
  </tr>
  <tr>
    <td width="33%"><a href=".github/screenshots/ranked.png"><img src=".github/screenshots/ranked.png" alt="Ranked" width="100%"></a></td>
    <td width="33%"><a href=".github/screenshots/training.png"><img src=".github/screenshots/training.png" alt="Training" width="100%"></a></td>
    <td width="33%"><a href=".github/screenshots/skins.png"><img src=".github/screenshots/skins.png" alt="Skins" width="100%"></a></td>
  </tr>
</table>

Browser client built with TypeScript, Three.js and Vite. It's still very rough, with a lot of things missing or not working correctly. Trust the process!

## Run

Requires Node.js 24 or later and Git.

```sh
git clone https://github.com/sonREvenge/brawlstars-web.git
cd brawlstars-web
npm start # installs dependencies, downloads client assets and starts localhost
```

Open [localhost:5173](http://localhost:5173). The first asset download is about 2.10 GB. Allow 8 GB of free disk space. Later starts reuse installed files.

## Free Firebase Hosting

For a no-cost static site on Firebase Spark, see [FIREBASE.md](FIREBASE.md).

## Cloudflare deployment

To host the browser game on Cloudflare Pages with runtime assets in R2, see [CLOUDFLARE.md](CLOUDFLARE.md).

## Assets

[Assets for v1.0](https://github.com/sonREvenge/brawlstars-web/releases/tag/v1.0) are installed by `npm start`. Test files are installed by `npm test`.

[All game assets, v70.647.1](https://github.com/sonREvenge/brawlstars-web/releases/tag/native-v1.0) contains the original models, textures, UI, audio, data, shaders and ARM64 `libg.so`, including unused game resources. Optional: `npm run native:setup`.

## Development

```sh
npm test
npm run build
npm --prefix web run preview
```

The compiled preview runs on [localhost:5174](http://localhost:5174). For deployment, include `web/public/assets` under `/assets` alongside the compiled files, or build with `BRAWL_COPY_PUBLIC=1`.

Code is in `web/src`, tests in `web/tests`, and extraction tools in `web/tools`. Python tools use `web/tools/requirements.txt`. Run `npm run assets:verify` to check installed client files.

Noncommercial use only. Provided as is, without warranty. Not affiliated with or endorsed by Supercell. Also, see [third party notices](web/THIRD-PARTY-NOTICES.txt).

[Discord](https://discord.gg/ZksZaUeDbW) · [License](LICENSE)
