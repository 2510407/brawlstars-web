# Free Firebase Hosting (Spark plan)

This route publishes the game code and runtime files together on one static
site. It does not use Cloudflare R2, Pages Functions, or a payment method.

Firebase Hosting Spark currently includes 10 GB Hosting storage and 10 GB
monthly data transfer without requiring payment details. The manifest lists
37,107 runtime files totalling about 5.52 GB; one deploy should fit storage.
A new full set of changed assets or retained older releases can exceed 10 GB.
If the monthly transfer quota runs out, Firebase disables the site until the
next cycle unless you upgrade. **Keep the Firebase project on Spark.**

## No local commands: deploy using GitHub Actions

This is the recommended route if you cannot use PowerShell, npm, or a tunnel.
GitHub's runner downloads the assets, builds the game, and uploads it to
Firebase. Your computer only needs a web browser.

1. At https://console.firebase.google.com/ create a Firebase project and keep
   its pricing plan on **Spark (no-cost)**. Open **Build > Hosting > Get started**
   to create the default Hosting site. Copy the **Project ID** from project
   settings. Do not choose Blaze.
2. In https://console.cloud.google.com/iam-admin/serviceaccounts select the
   same project. Create a dedicated service account named, for example,
   `github-hosting-deploy`. Assign **Firebase Hosting Admin** and **API Keys
   Viewer**. Firebase's action documentation also lists **Firebase
   Authentication Admin** for preview URLs and **Cloud Run Viewer** for
   projects using Cloud Run rewrites; this workflow uses neither feature.
3. Open that service account, choose **Keys > Add key > Create new key > JSON**.
   Download the JSON key. Keep it private and never paste it into a public
   GitHub file or chat.
4. In your GitHub repository, open **Settings > Secrets and variables >
   Actions > New repository secret**. Create:
   - `FIREBASE_PROJECT_ID`: the Project ID from step 1.
   - `FIREBASE_SERVICE_ACCOUNT`: the complete contents of the downloaded
     JSON key, including its braces.
5. Open **Actions > Deploy game to Firebase Hosting > Run workflow** on
   `main`. If GitHub asks you to enable Actions for the fork, enable them.
   The first job may take a long time because it downloads and uploads about
   5.5 GB and 37,107 files. Monitor the job log. If it fails, do not enable
   billing; read the error first.
6. Open `https://YOUR_PROJECT_ID.web.app/assets/game-data.json` to verify
   assets, then open `https://YOUR_PROJECT_ID.web.app/` to test the game.

The workflow uses a temporary GitHub runner with a documented 14 GB disk.
It moves assets into the deploy directory without making a second 5.5 GB
copy. Disk usage and upload time still depend on runner conditions. The first
remote deployment has not yet been tested end to end.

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
