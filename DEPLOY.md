# Deploying GRINDWORKS

The game is published at **https://grindworks.catbacon.com**. It's hosted on the home Unraid server (CrassusArca) as plain static files: Vite's `dist/` output served by an nginx container.

## Publish an update

1. Commit your changes and push them to `main` on GitHub.
2. Run the deploy script from the workstation:

   ```bash
   grindworks-deploy
   ```

3. The new version is live within seconds. Players get it the next time they load the page.

By default the script deploys **the latest commit on `origin/main`**, not your working copy:
- It fetches `origin/main` and checks it out in a temporary git worktree.
- It runs `npm ci && npm run build` there, so uncommitted changes and other branches are never shipped by accident.
- It uploads `dist/` to a new release folder on the server and switches the site to it in one atomic step. Visitors never see a half-uploaded game.
- It checks the result on the LAN and public URLs.

## Deploy script reference

| Command | What it does |
|---|---|
| `grindworks-deploy` | Build and deploy the latest committed `origin/main` |
| `grindworks-deploy --working-copy` | Build and deploy this checkout as-is, **including uncommitted changes**. The release name gets a `-dirty` suffix. Use it for quick live tests. |
| `grindworks-deploy --list` | List the releases on the server (`*` = live) |
| `grindworks-deploy --rollback` | Switch back to the previous release instantly (no rebuild) |
| `grindworks-deploy --help` | Usage |

**Check what's live:** every build includes a `release.json`:

```bash
curl https://grindworks.catbacon.com/release.json
# {"site":"grindworks","release":"20261208-150033-2dd8183","commit":"2dd8183","mode":"main","built":"..."}
```

Release names are `<YYYYMMDD-HHMMSS>-<commit>[-dirty]`. The server keeps the newest 5 releases plus whichever one is live.

## What gets published

- Everything `npm run build` puts in `dist/`: the game (`index.html` and `assets/`), the `public/` folder (audio, models), and the `.m4a` music, which the `copy-music` plugin in `vite.config.js` copies into `dist/music/`. A build is about 82 MB.
- **Not published:** `editor.html`, the Level Designer Console. Its save API only exists in `npm run dev`, so it's excluded from deploys. The other `*.html` previews in the repo root aren't part of the build.
- The uncompressed `music/*.wav` masters are git-ignored and never shipped.

## Requirements

- Run it from the workstation (`fedora26`) on the home network. It talks to the server at `192.168.50.149`.
- The script and the server credentials live in the ops repo `~/Documents/unraid-server`:
  - `sites/grindworks/deploy`, symlinked as `~/.local/bin/grindworks-deploy`
  - settings in `sites/grindworks/site.conf`
  - the shared logic in `sites/static-deploy`
  - credentials in that repo's git-ignored `.env.unraid`

  Nothing secret lives in this repo.
- Node and npm are needed for the build, the same as for `npm run build`.

## How it's hosted

```
browser ─► Cloudflare (grindworks.catbacon.com, proxied)
        ─► home router :443 ─► Nginx Proxy Manager (Let's Encrypt cert, HTTPS forced)
        ─► `grindworks` container (nginx:alpine, 192.168.50.149:8091, LAN only)
        ─► /mnt/user/appdata/grindworks/current → releases/<release>/
```

Caching:
- `assets/*`: Vite's content-hashed JS and CSS, cached for a year.
- `index.html`: always revalidated, so a deploy shows up straight away.
- Unhashed files (audio, models, music): cached for 1 hour. After replacing one of those files **under the same name**, some players may hear or see the old version for up to an hour. Renaming the file avoids that.
- Music supports range requests, so streaming and seeking work.

Full server-side details are in `~/Documents/unraid-server/docs/static-sites.md`.

## Troubleshooting

| Symptom | Check |
|---|---|
| The deploy script can't connect | Are you on the home network? Can you reach `http://192.168.50.149:8091/release.json`? |
| The site is down publicly but works on the LAN | Nginx Proxy Manager (`http://192.168.50.149:81`) and Cloudflare DNS for `grindworks` |
| The site is down everywhere | The `grindworks` container in the Unraid Docker tab |
| A bad release is live | `grindworks-deploy --rollback` |
| New music or audio doesn't play for some players | The 1-hour cache on unhashed files. Wait, or give the file a new name. |
