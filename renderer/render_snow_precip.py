#!/usr/bin/env python3
"""Render 7-day ECMWF IFS snow and precip accumulation frames.

Snow uses sf (metres of water equivalent) at a fixed 10:1 ratio.
Precip uses tp (metres). Both fields are accumulated from run start.
Only the sf and tp GRIB messages are downloaded, using each step's .index.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import requests

from palettes import (
    PRECIP_COLORS,
    PRECIP_LEVELS,
    PRECIP_TICKS,
    SNOW_COLORS,
    SNOW_LEVELS,
    SNOW_TICKS,
    palette_errors,
)
from units import FRAME_STEPS, precip_inches, run_id, snow_inches

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
AREAS_PATH = HERE / "areas.json"
BOUNDARIES = HERE / "boundaries"
PACIFIC = ZoneInfo("America/Los_Angeles")
SOURCES = (
    "https://data.ecmwf.int/forecasts",
    "https://ecmwf-forecasts.s3.amazonaws.com",
)
USER_AGENT = "snow-precip-map/1.0 (ECMWF IFS open data)"
DOWNLOAD_WORKERS = 6
FRAME_WIDTH = 900
WEBP_QUALITY = 70
KEEP_RUNS = 2

PRODUCTS = {
    "snow": {
        "param": "sf",
        "levels": SNOW_LEVELS,
        "colors": SNOW_COLORS,
        "ticks": SNOW_TICKS,
        "title": "Total Snow (10:1 Ratio) (Inches)",
        "to_in": snow_inches,
    },
    "precip": {
        "param": "tp",
        "levels": PRECIP_LEVELS,
        "colors": PRECIP_COLORS,
        "ticks": PRECIP_TICKS,
        "title": "Total Precipitation (Inches)",
        "to_in": precip_inches,
    },
}


def log(message: str) -> None:
    print(message, flush=True)


def load_areas() -> dict:
    with AREAS_PATH.open(encoding="utf-8") as handle:
        areas = json.load(handle)
    if not isinstance(areas, dict) or not areas:
        raise RuntimeError("renderer/areas.json must contain at least one area")
    return areas


def hour_label(moment: datetime) -> str:
    local = moment.astimezone(PACIFIC)
    hour = local.hour % 12 or 12
    suffix = "a" if local.hour < 12 else "p"
    return f"{hour}{suffix}"


def format_pacific(moment: datetime) -> str:
    local = moment.astimezone(PACIFIC)
    return f"{hour_label(moment)} {local.strftime('%a %b')} {local.day}"


def iso_z(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def session() -> requests.Session:
    client = requests.Session()
    client.headers.update({"User-Agent": USER_AGENT})
    return client


def request_bytes(client: requests.Session, url: str, byte_range: str | None = None) -> bytes:
    headers = {}
    if byte_range:
        headers["Range"] = f"bytes={byte_range}"
    last_error = "no attempt"
    for attempt in range(4):
        try:
            response = client.get(url, headers=headers, timeout=(20, 120))
            if response.status_code not in (200, 206):
                last_error = f"HTTP {response.status_code}"
            elif not response.content:
                last_error = "empty response"
            elif byte_range and response.status_code == 200 and len(response.content) > 0:
                # A 200 to a Range request means the server ignored the range.
                start_s, end_s = byte_range.split("-", 1)
                start, end = int(start_s), int(end_s)
                expected = end - start + 1
                if len(response.content) == expected:
                    return response.content
                if len(response.content) > end:
                    return response.content[start : end + 1]
                last_error = f"range ignored and body length {len(response.content)} != {expected}"
            else:
                return response.content
        except requests.RequestException as exc:
            last_error = str(exc)
        time.sleep(min(8, 2 ** attempt))
    raise RuntimeError(f"{url}: {last_error}")


def fetch_from_sources(client: requests.Session, path: str, byte_range: str | None = None) -> bytes:
    errors = []
    for source in SOURCES:
        url = f"{source}/{path}"
        try:
            return request_bytes(client, url, byte_range)
        except RuntimeError as exc:
            errors.append(str(exc))
    raise RuntimeError("; ".join(errors))


def index_path(date: str, cycle: str, step: int) -> str:
    return f"{date}/{cycle}z/ifs/0p1/oper/{date}{cycle}0000-{step}h-oper-fc-sfc.index"


def grib_path(date: str, cycle: str, step: int) -> str:
    return f"{date}/{cycle}z/ifs/0p1/oper/{date}{cycle}0000-{step}h-oper-fc-sfc.grib2"


def parse_index(raw: bytes) -> list[dict]:
    rows = []
    for line in raw.decode("utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    if not rows:
        raise RuntimeError("index contained no messages")
    return rows


def message_range(rows: list[dict], param: str) -> tuple[int, int]:
    matches = [row for row in rows if row.get("param") == param and row.get("levtype") == "sfc"]
    if not matches:
        raise RuntimeError(f"index has no surface message for {param}")
    row = matches[0]
    start = int(row["_offset"])
    length = int(row["_length"])
    if length < 50:
        raise RuntimeError(f"{param} message length {length} is too small")
    return start, length


def candidate_runs(now: datetime) -> list[tuple[str, str, datetime]]:
    """Newest 00z/12z cycles first, looking back far enough to cover a late publish."""
    runs = []
    day = now.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    for offset in range(0, 5):
        stamp = day - timedelta(days=offset)
        date = stamp.strftime("%Y%m%d")
        for cycle in ("12", "00"):
            run = stamp.replace(hour=int(cycle))
            if run <= now:
                runs.append((date, cycle, run))
    return runs


def find_latest_run(client: requests.Session, now: datetime | None = None) -> tuple[str, str, datetime]:
    now = now or datetime.now(timezone.utc)
    errors = []
    for date, cycle, run in candidate_runs(now):
        try:
            raw = fetch_from_sources(client, index_path(date, cycle, 168))
            rows = parse_index(raw)
            message_range(rows, "sf")
            message_range(rows, "tp")
            return date, cycle, run
        except RuntimeError as exc:
            errors.append(f"{date} {cycle}z: {exc}")
    raise RuntimeError("no complete IFS 00z or 12z run with a 168 h index: " + " | ".join(errors[:6]))


def download_step(date: str, cycle: str, step: int, data_dir: Path) -> dict[str, Path]:
    client = session()
    raw = fetch_from_sources(client, index_path(date, cycle, step))
    rows = parse_index(raw)
    paths = {}
    for param in ("sf", "tp"):
        start, length = message_range(rows, param)
        body = fetch_from_sources(
            client,
            grib_path(date, cycle, step),
            f"{start}-{start + length - 1}",
        )
        if len(body) != length:
            raise RuntimeError(
                f"{param} step {step}: downloaded {len(body)} bytes, expected {length}"
            )
        out = data_dir / f"ifs_{param}_{date}{cycle}_{step:03d}.grib2"
        out.write_bytes(body)
        paths[param] = out
    return paths


def download_all(date: str, cycle: str, data_dir: Path) -> dict[int, dict[str, Path]]:
    data_dir.mkdir(parents=True, exist_ok=True)
    downloaded: dict[int, dict[str, Path]] = {}
    with ThreadPoolExecutor(max_workers=DOWNLOAD_WORKERS) as pool:
        futures = {
            pool.submit(download_step, date, cycle, step, data_dir): step for step in FRAME_STEPS
        }
        for future in as_completed(futures):
            step = futures[future]
            downloaded[step] = future.result()
            log(f"downloaded step {step}")
    return downloaded


def configure_cartopy() -> None:
    BOUNDARIES.mkdir(parents=True, exist_ok=True)
    os.environ["CARTOPY_DATA_DIR"] = str(BOUNDARIES)
    import cartopy

    cartopy.config["data_dir"] = str(BOUNDARIES)
    cartopy.config["pre_existing_data_dir"] = str(BOUNDARIES)


def prefetch_boundaries() -> None:
    configure_cartopy()
    import cartopy.feature as cfeature
    import cartopy.io.shapereader as shapereader

    features = [
        cfeature.OCEAN.with_scale("10m"),
        cfeature.LAND.with_scale("10m"),
        cfeature.STATES.with_scale("10m"),
        cfeature.COASTLINE.with_scale("10m"),
        cfeature.BORDERS.with_scale("10m"),
        cfeature.LAKES.with_scale("10m"),
        cfeature.NaturalEarthFeature("cultural", "admin_2_counties", "10m"),
    ]
    for feature in features:
        shapereader.natural_earth(
            resolution=feature.scale, category=feature.category, name=feature.name
        )
    log(f"cached Natural Earth boundaries in {BOUNDARIES}")


def load_field(path: Path):
    import xarray as xr

    dataset = xr.open_dataset(path, engine="cfgrib", backend_kwargs={"indexpath": ""})
    try:
        variable = dataset[list(dataset.data_vars)[0]]
        longitude = ((variable.longitude + 180) % 360) - 180
        field = variable.assign_coords(longitude=longitude).sortby("longitude").load()
    finally:
        dataset.close()
    return field


def to_inches(field, product: str):
    converter = PRODUCTS[product]["to_in"]
    values = np.asarray(field.values, dtype=float)
    converted = np.vectorize(converter, otypes=[float])(values)
    return field.copy(data=converted)


def domain_slice(field, extent: list[float]):
    west, east, south, north = extent
    lat = field.latitude
    if float(lat[0]) > float(lat[-1]):
        return field.sel(longitude=slice(west, east), latitude=slice(north, south))
    return field.sel(longitude=slice(west, east), latitude=slice(south, north))


def contour_slice(field, extent: list[float]):
    west, east, south, north = extent
    lat = field.latitude
    if float(lat[0]) > float(lat[-1]):
        return field.sel(
            longitude=slice(west - 0.5, east + 0.5),
            latitude=slice(north + 0.5, south - 0.5),
        )
    return field.sel(
        longitude=slice(west - 0.5, east + 0.5),
        latitude=slice(south - 0.5, north + 0.5),
    )


def nearest_value(field, lat: float, lon: float) -> float:
    return float(field.sel(longitude=lon, latitude=lat, method="nearest"))


def render_frame(field_in, product: str, run: datetime, step: int, area: dict, domain_key: str, out_webp: Path, model_max: float) -> float:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import BoundaryNorm, ListedColormap
    import cartopy.crs as ccrs
    import cartopy.feature as cfeature
    from PIL import Image

    spec = PRODUCTS[product]
    extent = area["domains"][domain_key]
    cmap = ListedColormap(spec["colors"])
    cmap.set_under((1, 1, 1, 0))
    cmap.set_over(spec["colors"][-1])
    norm = BoundaryNorm(spec["levels"], cmap.N)

    midlat = (extent[2] + extent[3]) / 2
    aspect = (extent[3] - extent[2]) / ((extent[1] - extent[0]) * np.cos(np.radians(midlat)))
    width = 12.0
    map_w = width - 0.2
    map_h = map_w * aspect
    top, bottom = 0.42, 0.78
    height = map_h + top + bottom
    fig = plt.figure(figsize=(width, height), dpi=100, facecolor="white")
    projection = ccrs.PlateCarree()
    axis = fig.add_axes([0.1 / width, bottom / height, map_w / width, map_h / height], projection=projection)
    axis.set_extent(extent, crs=projection)
    axis.set_aspect("auto")
    axis.set_facecolor("#eef3fb")
    axis.add_feature(cfeature.OCEAN.with_scale("10m"), facecolor="#eef3fb", zorder=0)
    axis.add_feature(cfeature.LAND.with_scale("10m"), facecolor="#fbfbfb", zorder=0)

    sub = contour_slice(field_in, extent)
    axis.contourf(
        sub.longitude,
        sub.latitude,
        sub.values,
        levels=spec["levels"],
        cmap=cmap,
        norm=norm,
        extend="max",
        transform=projection,
        zorder=2,
    )

    counties = cfeature.NaturalEarthFeature("cultural", "admin_2_counties", "10m", facecolor="none")
    axis.add_feature(counties, edgecolor="#a8a8a8", linewidth=0.35, zorder=3)
    axis.add_feature(cfeature.STATES.with_scale("10m"), edgecolor="#333333", linewidth=0.8, zorder=3)
    axis.add_feature(cfeature.COASTLINE.with_scale("10m"), edgecolor="#222222", linewidth=0.9, zorder=3)
    axis.add_feature(cfeature.BORDERS.with_scale("10m"), edgecolor="#222222", linewidth=0.9, zorder=3)
    axis.add_feature(cfeature.LAKES.with_scale("10m"), facecolor="none", edgecolor="#444444", linewidth=0.4, zorder=3)

    grid_step = 1 if (extent[1] - extent[0]) < 7 else 2
    label_style = dict(fontsize=9, color="#222", zorder=5, bbox=dict(fc="white", ec="none", alpha=0.55, pad=0.6))
    for lon in range(int(np.ceil(extent[0] / grid_step) * grid_step), int(np.floor(extent[1])) + 1, grid_step):
        if lon <= extent[0] + 0.2 or lon >= extent[1] - 0.2:
            continue
        axis.plot([lon, lon], [extent[2], extent[3]], color="#888", lw=0.5, ls=(0, (1, 3)), transform=projection, zorder=4)
        axis.text(lon, extent[3] - (extent[3] - extent[2]) * 0.008, f"{abs(lon)}°W", ha="center", va="top", transform=projection, **label_style)
    for lat in range(int(np.ceil(extent[2])), int(np.floor(extent[3])) + 1):
        if lat <= extent[2] + 0.1 or lat >= extent[3] - 0.2:
            continue
        axis.plot([extent[0], extent[1]], [lat, lat], color="#888", lw=0.5, ls=(0, (1, 3)), transform=projection, zorder=4)
        axis.text(extent[1] - (extent[1] - extent[0]) * 0.006, lat, f"{lat}°N", ha="right", va="center", transform=projection, **label_style)

    marker = nearest_value(field_in, area["lat"], area["lon"])
    axis.plot(area["lon"], area["lat"], marker="o", ms=7, mfc="white", mec="black", mew=1.6, transform=projection, zorder=6)
    axis.annotate(
        f"{area['name']} {marker:.1f}\"",
        (area["lon"], area["lat"]),
        xytext=(8, 0),
        textcoords="offset points",
        va="center",
        fontsize=11,
        weight="bold",
        color="black",
        zorder=6,
        bbox=dict(fc="white", ec="none", alpha=0.75, pad=1.2),
    )

    valid = run + timedelta(hours=step)
    header_y = (height - top / 2) / height
    fig.text(
        0.1 / width,
        header_y,
        f"ECMWF IFS 0.1°  Init {format_pacific(run)} PT  •  {spec['title']}",
        fontsize=11,
        weight="bold",
        ha="left",
        va="center",
    )
    fig.text(
        (width - 0.1) / width,
        header_y,
        f"Hour: {step}  •  Valid {format_pacific(valid)} PT",
        fontsize=11,
        weight="bold",
        ha="right",
        va="center",
    )

    color_axis = fig.add_axes([0.25 / width, 0.3 / height, 8.6 / width, 0.17 / height])
    mapped = plt.cm.ScalarMappable(norm=norm, cmap=cmap)
    colorbar = fig.colorbar(mapped, cax=color_axis, orientation="horizontal", ticks=spec["ticks"], spacing="uniform", drawedges=False)
    colorbar.ax.tick_params(labelsize=8, length=0, pad=2)
    colorbar.ax.xaxis.set_ticks_position("top")
    colorbar.outline.set_linewidth(0.6)
    colorbar.ax.set_xticklabels([f"{tick:g}" for tick in spec["ticks"]])
    fig.text((width - 0.15) / width, 0.32 / height, f"Max: {model_max:.1f}", fontsize=12, weight="bold", ha="right")
    fig.text(
        0.1 / width,
        0.07 / height,
        "Based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF), "
        "CC BY 4.0. Modified by PowRecon. Boundaries: Natural Earth.",
        fontsize=7.5,
        color="#444",
    )

    png_path = out_webp.with_suffix(".png")
    fig.savefig(png_path, facecolor="white")
    plt.close(fig)

    image = Image.open(png_path).convert("RGB")
    if image.width != FRAME_WIDTH:
        new_height = max(1, round(image.height * FRAME_WIDTH / image.width))
        image = image.resize((FRAME_WIDTH, new_height), Image.Resampling.LANCZOS)
    image.save(out_webp, "WEBP", quality=WEBP_QUALITY, method=6)
    png_path.unlink(missing_ok=True)
    return marker


def write_loop(frame_paths: list[Path], dest: Path) -> None:
    from PIL import Image

    images = [Image.open(path).convert("RGB") for path in frame_paths]
    duration = [400] * (len(images) - 1) + [2000]
    images[0].save(dest, save_all=True, append_images=images[1:], duration=duration, loop=0, quality=WEBP_QUALITY)
    for image in images:
        image.close()


def assert_non_decreasing(frames: list[dict], product: str) -> None:
    previous = None
    for frame in frames:
        value = frame[product]["marker"]
        if previous is not None and value + 1e-6 < previous:
            raise RuntimeError(
                f"{product} accumulation decreased at hour {frame['step']}: {previous} -> {value}"
            )
        previous = value


def prune_runs(area_dir: Path, keep: int = KEEP_RUNS) -> None:
    runs = sorted(
        [path for path in area_dir.iterdir() if path.is_dir() and path.name.isdigit() and len(path.name) == 10],
        reverse=True,
    )
    for stale in runs[keep:]:
        shutil.rmtree(stale)


def publish_run(temp_dir: Path, area_dir: Path, run_folder: str, latest: dict) -> None:
    area_dir.mkdir(parents=True, exist_ok=True)
    final_dir = area_dir / run_folder
    backup = area_dir / f".replacing-{run_folder}"
    if backup.exists():
        shutil.rmtree(backup)
    if final_dir.exists():
        final_dir.rename(backup)
    temp_dir.rename(final_dir)
    if backup.exists():
        shutil.rmtree(backup)
    latest_path = area_dir / "latest.json"
    tmp_latest = area_dir / "latest.json.tmp"
    tmp_latest.write_text(json.dumps(latest, indent=2) + "\n", encoding="utf-8")
    tmp_latest.replace(latest_path)
    prune_runs(area_dir)


def render_area(area_key: str, area: dict, date: str, cycle: str, run: datetime, output_root: Path, domains: list[str], make_loop: bool) -> dict:
    work = output_root / f".work-{area_key}-{run_id(date, cycle)}-{os.getpid()}"
    if work.exists():
        shutil.rmtree(work)
    data_dir = work / "data"
    frame_dir = work / "frames"
    frame_dir.mkdir(parents=True)
    try:
        downloaded = download_all(date, cycle, data_dir)
        manifest = {
            "model": "ECMWF IFS 0.1",
            "run": iso_z(run),
            "runId": run_id(date, cycle),
            "area": area_key,
            "domains": {},
        }
        previous_marker = {domain: {"snow": None, "precip": None} for domain in domains}
        domain_frames = {domain: [] for domain in domains}
        loop_paths = {(domain, product): [] for domain in domains for product in PRODUCTS}

        for step in FRAME_STEPS:
            paths = downloaded[step]
            fields = {
                "snow": to_inches(load_field(paths["sf"]), "snow"),
                "precip": to_inches(load_field(paths["tp"]), "precip"),
            }
            entry_by_domain = {}
            for domain in domains:
                extent = area["domains"][domain]
                entry = {"step": step, "valid": iso_z(run + timedelta(hours=step))}
                for product, field in fields.items():
                    subset = domain_slice(field, extent)
                    if subset.size == 0:
                        raise RuntimeError(f"empty {domain} slice at step {step}")
                    domain_max = float(np.nanmax(subset.values))
                    filename = f"{area_key}_{domain}_{product}_{step:03d}h.webp"
                    marker = render_frame(
                        field,
                        product,
                        run,
                        step,
                        area,
                        domain,
                        frame_dir / filename,
                        domain_max,
                    )
                    prior = previous_marker[domain][product]
                    if prior is not None and marker + 1e-6 < prior:
                        raise RuntimeError(
                            f"{area_key} {domain} {product} decreased at hour {step}: {prior} -> {marker}"
                        )
                    previous_marker[domain][product] = marker
                    entry[product] = {
                        "file": filename,
                        "marker": round(marker, 2),
                        "domainMax": round(domain_max, 2),
                    }
                    loop_paths[(domain, product)].append(frame_dir / filename)
                entry_by_domain[domain] = entry
                domain_frames[domain].append(entry)
            snow_marker = entry_by_domain[domains[0]]["snow"]["marker"]
            precip_marker = entry_by_domain[domains[0]]["precip"]["marker"]
            log(f"step {step}: snow {snow_marker} in, precip {precip_marker} in")
            for param_path in paths.values():
                param_path.unlink(missing_ok=True)

        for domain in domains:
            assert_non_decreasing(domain_frames[domain], "snow")
            assert_non_decreasing(domain_frames[domain], "precip")
            manifest["domains"][domain] = {"frames": domain_frames[domain]}
            if make_loop:
                for product in PRODUCTS:
                    write_loop(
                        loop_paths[(domain, product)],
                        frame_dir / f"{area_key}_{domain}_{product}_loop.webp",
                    )

        (frame_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        latest = {
            "area": area_key,
            "run": manifest["run"],
            "runId": manifest["runId"],
            "completedAt": iso_z(datetime.now(timezone.utc)),
            "model": manifest["model"],
        }
        publish_run(frame_dir, output_root / area_key, manifest["runId"], latest)
        log(f"published {area_key} {manifest['runId']}")
        return manifest
    finally:
        if work.exists():
            shutil.rmtree(work, ignore_errors=True)


def already_complete(output_root: Path, area_key: str, date: str, cycle: str, domains: list[str]) -> bool:
    run_folder = output_root / area_key / run_id(date, cycle)
    manifest_path = run_folder / "manifest.json"
    latest_path = output_root / area_key / "latest.json"
    if not manifest_path.exists() or not latest_path.exists():
        return False
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    latest = json.loads(latest_path.read_text(encoding="utf-8"))
    if latest.get("runId") != run_id(date, cycle):
        return False
    for domain in domains:
        frames = manifest.get("domains", {}).get(domain, {}).get("frames", [])
        if len(frames) != len(FRAME_STEPS):
            return False
        for frame in frames:
            for product in ("snow", "precip"):
                if not (run_folder / frame[product]["file"]).exists():
                    return False
    return True


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Render IFS snow and precip frames")
    parser.add_argument("--date", help="Run date YYYYMMDD. Omit to use the newest complete 00z or 12z run.")
    parser.add_argument("--cycle", choices=["00", "12"], help="Run cycle. Required with --date.")
    parser.add_argument("--area", help="Area key from areas.json. Default: every area.")
    parser.add_argument("--domain", help="One domain key. Default: every domain on the area.")
    parser.add_argument("--output", default=str(PROJECT / "output"))
    parser.add_argument("--loop", action="store_true", help="Also write an animated WebP loop.")
    parser.add_argument("--prefetch-boundaries", action="store_true")
    parser.add_argument("--force", action="store_true", help="Re-render even if the run is already complete.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    problems = palette_errors()
    if problems:
        raise RuntimeError("; ".join(problems))
    if args.prefetch_boundaries:
        prefetch_boundaries()
        return 0

    configure_cartopy()
    areas = load_areas()
    if args.area:
        if args.area not in areas:
            raise RuntimeError(f"unknown area {args.area}")
        selected = {args.area: areas[args.area]}
    else:
        selected = areas

    client = session()
    if args.date:
        if not args.cycle:
            raise RuntimeError("--cycle is required with --date")
        date, cycle = args.date, args.cycle
        run = datetime.strptime(date + cycle, "%Y%m%d%H").replace(tzinfo=timezone.utc)
        raw = fetch_from_sources(client, index_path(date, cycle, 168))
        rows = parse_index(raw)
        message_range(rows, "sf")
        message_range(rows, "tp")
    else:
        date, cycle, run = find_latest_run(client)
        log(f"newest complete run {date} {cycle}z")

    output_root = Path(args.output)
    output_root.mkdir(parents=True, exist_ok=True)
    rendered = 0
    for area_key, area in selected.items():
        domains = [args.domain] if args.domain else list(area["domains"])
        for domain in domains:
            if domain not in area["domains"]:
                raise RuntimeError(f"area {area_key} has no domain {domain}")
        if not args.force and already_complete(output_root, area_key, date, cycle, domains):
            log(f"{area_key} {run_id(date, cycle)} already complete")
            continue
        render_area(area_key, area, date, cycle, run, output_root, domains, args.loop)
        rendered += 1
    if rendered == 0:
        log("nothing to render")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001 - CLI boundary
        print(f"render failed: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
