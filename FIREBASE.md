# Free Firebase Hosting (Spark plan)

This route publishes the game code and runtime files together on one static
site. It does not use Cloudflare R2, Pages Functions, or a payment method.

Firebase Hosting Spark currently includes 10 GB Hosting storage and 10 GB
monthly data transfer without requiring payment details. The manifest lists
37,107 runtime files totalling about 5.52 GB; one deploy should fit storage.
A new full set of changed assets or retained older releases can exceed 10 GB.
If the monthly transfer quota runs out, Firebase disables the site until the
next cycle unless you upgrade. **Keep the Firebase project on Spark.**

## Windows PowerShell

1. Install Git, Node.js 24 or later and Python is not required for this route.
   Make sure you have at least 8 GB free on your computer.
2. Create a project at https://console.firebase.google.com/ and select **Spark**
   (no-cost). Open **Build > Hosting > Get started** to create the Hosting site.
   Copy the **Project ID** from Project settings.
3. In PowerShell run:

```powershell
git clone https://github.com/2510407/brawlstars-web.git
cd brawlstars-web
npm start
```

Wait for all client assets to download and for the local game to start. Stop
the server with Ctrl+C. The assets stay under `web/public/assets`.

4. Build the complete site, including assets:

```powershell
$env:BRAWL_COPY_PUBLIC='1'
npm run build
```

5. Install and sign in to Firebase CLI, then deploy from the repository root:

```powershell
npm install -g firebase-tools
firebase login
firebase deploy --only hosting --project YOUR_PROJECT_ID
```

Use your real Firebase Project ID in the last command. The first upload is
large and can take a while. The resulting URL is normally
`https://YOUR_PROJECT_ID.web.app`. If Firebase asks to initialize Hosting,
choose the existing project and ensure the public directory is `web/dist`;
the repository already contains `firebase.json`, so avoid overwriting it.

The Cloudflare `_routes.json` copied into the site is ignored by Firebase.
`web/functions` is not deployed. This site runs the game's browser client
and local profile; it is not an official game server.

## Verify

Open `https://YOUR_PROJECT_ID.web.app/assets/game-data.json` and check
that it returns JSON. Then open the site home page and try the game.
If a deployment reports storage quota exceeded, delete obsolete Hosting
releases rather than upgrading to Blaze. If uploading tens of thousands of
files encounters a different service limit, keep the error log and investigate
before trying a paid plan.

The original noncommercial license and third-party notices still apply.
