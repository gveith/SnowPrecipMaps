# Integrate into PowRecon on Replit

Do this later. This project stays standalone until then. Do not copy files by editing this repo into PowRecon from here.

PowRecon uses React 18, Vite, TypeScript, Tailwind, Express, TanStack Query, node-cron, and `@replit/object-storage`. Its `.replit` uses `python-base-3.13` and `nodejs-22` and deploys as a VM.

## Steps

1. Copy `renderer/` into the PowRecon repo. Keep `areas.json`, `boundaries/`, and the Python modules together.

2. Install the Python packages in a virtualenv and add that install step to the `[deployment] build` command in `.replit`. If `eccodes` fails to import on Replit, add the Nix package `eccodes` to `packages`. Also add PROJ and GEOS if Cartopy cannot import. Point `SNOW_PRECIP_PYTHON` at the virtualenv interpreter.

3. Copy `server/snow-precip.ts` and `server/storage.ts` into `server/services/`. Mount `createSnowPrecipRouter()` at `/api/snow-precip`, and call `startSnowPrecipJob()` from the server. Gate the job with `SNOW_PRECIP_MAP_ENABLED`. Keep `GET /health` reporting the snow-precip run, or fold those fields into the app health response.

4. Add a Replit Object Storage implementation of the storage interface (`read`, `write`, `list`, `delete`) using `@replit/object-storage`. Local disk on a deployment is not reliable. The renderer currently writes local files; the job should upload a finished run and update `latest.json` only after every frame is stored. Keep the last good run if a render or upload fails.

5. Copy `client/src/SevenDaySnowPrecipMap.tsx` into `client/src/components/`, wrap it in the app's `CollapsibleCard`, and add it to `client/src/pages/home.tsx` as a new section below the Tropical Tidbits map. Leave the Tropical Tidbits map unchanged. The component expects a TanStack Query provider, which PowRecon already has.

## Notes for the move

- The browser never downloads GRIB. Page loads read cached frames only.
- Attribution on each frame includes "Modified by PowRecon."
- This build renders IFS 0.1° only, for both the PNW and Cascades domains. NBM is a later fallback, used only when no complete IFS 00z or 12z run is available.
- Hourly checks are enough. 00z and 12z are the only cycles this map uses.
- Local `output/` is a cache of rendered frames. It can be deleted; the next successful render rebuilds it. On Replit, treat Object Storage as the durable copy and document the same two-run retention.
