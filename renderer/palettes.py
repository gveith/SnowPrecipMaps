"""Discrete snow and precip colour bands sampled for the reference maps."""

SNOW_TICKS = [
    0.1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30,
    32, 34, 36, 38, 40, 42, 44, 46, 48,
]
SNOW_LEVELS = [
    0.1, 0.55, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5,
    9, 9.5, 10, 11.0, 12, 13.0, 14, 15.0, 16, 17.0, 18, 19.0, 20, 21.0, 22, 23.0,
    24, 25.0, 26, 27.0, 28, 29.0, 30, 31.0, 32, 33.0, 34, 35.0, 36, 37.0, 38, 39.0,
    40, 41.0, 42, 43.0, 44, 45.0, 46, 47.0, 48,
]
SNOW_COLORS = [
    "#ffffff", "#dddddd", "#979797", "#6e6e6e", "#505050", "#a3d1f7", "#86b7f5",
    "#66a3ee", "#5595ed", "#4481e9", "#376ce3", "#2f62cb", "#2758bc", "#38078b",
    "#450a89", "#520d87", "#5f1085", "#791784", "#931e81", "#b8277e", "#df317b",
    "#e03683", "#e54d99", "#ea69ac", "#ed77b4", "#e98ec2", "#e692c4", "#de9cc9",
    "#d8a6ce", "#ceb4d5", "#c5c2dc", "#bbd6e7", "#b8deeb", "#b2ecf1", "#adf8f7",
    "#a9f0ef", "#94d8d8", "#83bbc3", "#89b7c8", "#8bb4c9", "#8eb1cc", "#92afce",
    "#92afce", "#96acd2", "#9aa7d5", "#9aa7d5", "#9ea4d8", "#a4a1db", "#a4a1db",
    "#a89ddf", "#ab9be1", "#b098e4", "#b098e4", "#b693ea", "#b693ea", "#bd93eb",
    "#bf8dee", "#c68af2",
]

PRECIP_TICKS = [
    0.01, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9, 1.2, 1.6, 2, 3, 4, 6, 8, 10, 12,
    14, 16, 18, 20,
]
PRECIP_LEVELS = [
    0.01, 0.03, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8,
    0.9, 1.05, 1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 3.5, 4, 5.0, 6, 7.0, 8, 9.0, 10,
    11.0, 12, 13.0, 14, 15.0, 16, 17.0, 18, 19.0, 20,
]
PRECIP_COLORS = [
    "#ffffff", "#bfbebc", "#a9a4a4", "#808080", "#6d6d6d", "#c4f8b2", "#adf399",
    "#99f281", "#82ef68", "#56b33d", "#4aa032", "#2f63cd", "#4482e7", "#66a3f1",
    "#a5d3f5", "#c3eff5", "#fdf8ac", "#fae37f", "#f4bd51", "#ed8634", "#eb5a2a",
    "#d23420", "#bb281b", "#991e13", "#7d170e", "#613e34", "#87655c", "#af8f85",
    "#c2a198", "#ecddd6", "#cec9df", "#a9a0c5", "#938cbb", "#6f5ea0", "#645290",
    "#6f1371", "#821b83", "#a220aa", "#b024ba", "#cb2bd6",
]


def palette_errors() -> list[str]:
    """Return problems if a palette cannot drive BoundaryNorm."""
    errors: list[str] = []
    for name, levels, colors, ticks in (
        ("snow", SNOW_LEVELS, SNOW_COLORS, SNOW_TICKS),
        ("precip", PRECIP_LEVELS, PRECIP_COLORS, PRECIP_TICKS),
    ):
        if len(levels) != len(colors) + 1:
            errors.append(
                f"{name}: levels ({len(levels)}) must be one longer than colors ({len(colors)})"
            )
        if any(levels[i] >= levels[i + 1] for i in range(len(levels) - 1)):
            errors.append(f"{name}: levels must be strictly increasing")
        missing = [tick for tick in ticks if tick not in levels]
        if missing:
            errors.append(f"{name}: ticks missing from levels: {missing}")
    return errors
