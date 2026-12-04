"""Check floor JSON for digitizing mistakes (run after editing data/floors/).

Usage, from backend/:  python scripts/validate_floors.py [data_dir]
Also checks the floors against data/campus.json (buildings, room prefixes).
Exit code 1 if there are errors.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.campus import CampusDataError, load_campus  # noqa: E402
from app.config import DEFAULT_CAMPUS_FILE, DEFAULT_DATA_DIR  # noqa: E402
from app.navigation.checks import check_campus, check_graph  # noqa: E402
from app.navigation.graph import FloorDataError, load_graph  # noqa: E402


def main(argv: list[str]) -> int:
    data_dir = Path(argv[1]) if len(argv) > 1 else DEFAULT_DATA_DIR
    try:
        graph = load_graph(data_dir)
        campus = load_campus(DEFAULT_CAMPUS_FILE)
    except (FloorDataError, CampusDataError) as exc:
        print(f"ERROR    {exc}")
        return 1

    floors = ", ".join(f"{f.building}{f.floor} ({f.source})" for f in graph.floors)
    print(f"Floors: {floors}")
    print(f"{len(graph.rooms)} rooms, {len(graph.nodes)} nodes, {len(graph.edges)} edges")

    issues = check_graph(graph) + check_campus(graph, campus)
    for issue in issues:
        print(f"{issue.level.upper():8} {issue.message}")
    errors = sum(1 for i in issues if i.level == "error")
    print("OK: no problems found" if not issues else f"{errors} error(s), {len(issues) - errors} warning(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
