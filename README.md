# 7-day snow and precip map

Standalone local map of ECMWF IFS 0.1° snowfall (fixed 10:1) and total precipitation for the next 168 hours. The renderer writes WebP frames. The browser only plays those images.

This folder is the whole project. It does not read or modify PowRecon.

## What you need

- Node.js 22 or newer
- Python 3.11 or newer
- Network access to `data.ecmwf.int` (mirror: `ecmwf-forecasts.s3.amazonaws.com`) and, on first setup, Natural Earth

No API keys.

On Linux, the Python wheels used by setup include ecCodes, PROJ, and GEOS. If Cartopy fails to import, install the system packages `libproj-dev`, `proj-data`, and `libgeos-dev`.

On Windows, `pip install eccodes` includes the ecCodes library. If that import fails, install the Microsoft Visual C++ Redistributable.

## Setup

From the project folder:

Windows PowerShell:

```powershell
npm run setup
```

Linux or Replit:

```bash
npm run setup
```

Setup creates `renderer/.venv`, installs `renderer/requirements.txt`, caches Natural Earth boundaries in `renderer/boundaries/`, and installs the Node packages.

## Render and run

Render the newest complete 00z or 12z IFS run:

```powershell
npm run render
```

```bash
npm run render
```

Start the demo page and API:

```powershell
npm run dev
```

```bash
npm run dev
```

Open `http://localhost:3000`. If no complete run is on disk, the server starts a render of the latest run. The page shows "Map not available yet" until that render finishes, then loads the map.

Optional render flags, passed through `npm run render --`:

- `--date 20261229 --cycle 12` render one run
- `--area bachelor` render one area from `renderer/areas.json`
- `--domain pnw` render one domain
- `--loop` also write an animated WebP
- `--force` re-render a run that is already complete

## Checks

```powershell
npm test
```

```bash
npm test
```

`npm test` runs the conversion unit tests, a frame-name check, and TypeScript compile.

## API

- `GET /health` — overall status, last successful run, runtime info, dependency status, and request metrics
- `GET /api/snow-precip/manifest?area=bachelor` — latest complete manifest
- `GET /api/snow-precip/frame/:area/:run/:file` — one WebP frame, cached for a year

Frames live under `output/{area}/{YYYYMMDDHH}/`. `output/{area}/latest.json` points at the newest complete run. The last two runs are kept. A failed render leaves the previous run in place.

The server checks hourly for a new 00z or 12z run and renders one run at a time. Set `SNOW_PRECIP_PYTHON` to choose the Python interpreter. Set `SNOW_PRECIP_JOB_ENABLED=0` to turn the hourly job off. Set `PORT` to change the listen port (default 3000).

## Adding a ski area

Add one entry to `renderer/areas.json` with `name`, `lat`, `lon`, and `domains`, then render again. The server reads that file for the area list.

## Data and attribution

Snow inches = `sf` (metres of water equivalent) × 1000 × 10 / 25.4. Precip inches = `tp` (metres) × 39.3701.

Each frame includes: "Based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF), CC BY 4.0. Modified by PowRecon. Boundaries: Natural Earth."

IFS 06z and 18z are not used. 06z does not reach 168 h on the schedule this map needs, and 18z 0.1° was unavailable when this project was specified. The NBM fallback is not part of this build.
