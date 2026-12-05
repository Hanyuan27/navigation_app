"""Campus buildings from data/campus.json: names, room-number prefixes and
geographic outlines.

The outlines only serve the browser, which suggests the building from the
device location (the coordinates never leave the device). The indoor
position always comes from a room number the user typed or photographed:
its prefix names the building (F = Fiterman Hall, N/S = Main Building) and
its digits name the floor (F1205 -> floor 12, S410 -> floor 4).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


class CampusDataError(ValueError):
    """campus.json is malformed."""


@dataclass(frozen=True)
class CampusBuilding:
    id: str
    name: str
    address: str
    room_prefixes: tuple[str, ...]
    example_room: str
    center: tuple[float, float]  # (latitude, longitude)
    outline: tuple[tuple[float, float], ...] = ()  # footprint polygon, if known
    radius_m: float = 0.0  # approximate footprint when there is no outline


@dataclass(frozen=True)
class Campus:
    name: str = ""
    buildings: tuple[CampusBuilding, ...] = ()

    def by_id(self, building_id: str | None) -> CampusBuilding | None:
        return next((b for b in self.buildings if b.id == building_id), None)

    def for_prefix(self, prefix: str) -> CampusBuilding | None:
        """The building whose room numbers start with this letter."""
        letter = prefix[:1].upper()
        return next((b for b in self.buildings if letter in b.room_prefixes), None)


def _lat_lng(value: Any, where: str) -> tuple[float, float]:
    if not (isinstance(value, list) and len(value) == 2 and all(isinstance(v, (int, float)) for v in value)):
        raise CampusDataError(f"{where}: expected [latitude, longitude]")
    lat, lng = float(value[0]), float(value[1])
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise CampusDataError(f"{where}: {value} is not a valid [latitude, longitude]")
    return lat, lng


def load_campus(path: Path | None) -> Campus:
    """Read campus.json. A missing file means no campus data (rooms map by prefix only)."""
    if path is None or not Path(path).is_file():
        return Campus()
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    buildings: list[CampusBuilding] = []
    owners: dict[str, str] = {}
    for raw in data.get("buildings", []):
        building_id = str(raw.get("id", "")).strip()
        where = f"campus building {building_id or '?'}"
        if not building_id or not str(raw.get("name", "")).strip():
            raise CampusDataError(f"{where}: id and name are required")
        if any(b.id == building_id for b in buildings):
            raise CampusDataError(f"{where}: defined twice")
        prefixes = tuple(str(p).strip().upper() for p in raw.get("room_prefixes", []))
        if not prefixes or not all(len(p) == 1 and p.isalpha() for p in prefixes):
            raise CampusDataError(f"{where}: room_prefixes must be single letters")
        for prefix in prefixes:
            if prefix in owners:
                raise CampusDataError(f"{where}: room prefix {prefix} is already used by {owners[prefix]}")
            owners[prefix] = building_id
        outline = tuple(_lat_lng(p, f"{where} outline") for p in raw.get("outline", []))
        radius = float(raw.get("radius_m", 0))
        if len(outline) < 3 and radius <= 0:
            raise CampusDataError(f"{where}: needs an outline of 3+ points or a positive radius_m")
        buildings.append(
            CampusBuilding(
                id=building_id,
                name=str(raw["name"]).strip(),
                address=str(raw.get("address", "")).strip(),
                room_prefixes=prefixes,
                example_room=str(raw.get("example_room", "")).strip(),
                center=_lat_lng(raw.get("center"), f"{where} center"),
                outline=outline,
                radius_m=radius,
            )
        )
    return Campus(str(data.get("campus", "")), tuple(buildings))
