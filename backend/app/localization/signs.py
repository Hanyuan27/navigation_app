"""Visual landmark localization without GPS (design doc section 5).

The room number on the nearest door (typed by the user or read from a
photo) and landmark names are matched to map nodes. A room number also
says where the user is in the campus: its letter names the building
(campus.json: F = Fiterman Hall, N/S = Main Building) and its digits the
floor (F1205 -> floor 12, S410 -> floor 4, F730A -> floor 7).

The result is always a list of candidates for the user to confirm: a door
sign only says the user is near that room, not exactly where they stand or
which way they face.

Also home of find_rooms(), the room database lookup behind the agent's
find_room tool.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from string import ascii_uppercase

from ..campus import Campus, CampusBuilding
from ..navigation.graph import Graph, Room

# A building letter, a room number and an optional suffix letter, e.g. "F1205",
# "f-1205", "F 12O5" (OCR), "F-930A". The digits are matched lazily so that a
# trailing letter reads as a suffix ("F730B"), not as a misread digit.
_ROOM_TOKEN = re.compile(r"(?<![A-Za-z])([A-Za-z])\s*[-.]?\s*([0-9OoIlSBZG]{3,4}?)([A-Za-z]?)(?![0-9A-Za-z])")
# A number typed without its building letter, e.g. "1205" or "730A".
_BARE_NUMBER = re.compile(r"(?<![A-Za-z0-9])(\d{3,4})([A-Za-z]?)(?![0-9A-Za-z])")
_OCR_DIGITS = str.maketrans({"O": "0", "o": "0", "I": "1", "l": "1", "S": "5", "B": "8", "Z": "2", "G": "6"})
_FLOOR_PATTERNS = [
    re.compile(r"\b(?:floor|level|fl\.?)\s*(\d{1,2})\b", re.IGNORECASE),
    re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)\s*(?:floor|fl)\b", re.IGNORECASE),
    re.compile(r"(\d{1,2})\s*(?:楼|层)"),
]

_LANDMARKS = {
    "escalator": ("escalator", None),
    "扶梯": ("escalator", None),
    "elevator": ("elevator", None),
    "lift": ("elevator", None),
    "电梯": ("elevator", None),
    "east stairs": ("stairs", "east"),
    "west stairs": ("stairs", "west"),
    "stairs": ("stairs", None),
    "staircase": ("stairs", None),
    "stairwell": ("stairs", None),
    "楼梯": ("stairs", None),
}

_SYNONYMS = {
    "bathroom": "restroom", "bathrooms": "restroom", "toilet": "restroom", "toilets": "restroom",
    "washroom": "restroom", "wc": "restroom", "restrooms": "restroom", "厕所": "restroom",
    "洗手间": "restroom", "卫生间": "restroom",
    "advising": "advisement", "advisor": "advisement", "adviser": "advisement",
    "tutor": "tutoring", "tutors": "tutoring",
    "computers": "computer", "电脑": "computer", "机房": "computer",
    "laboratory": "lab", "实验室": "lab",
    "library": "study", "quiet": "study", "自习": "study",
    "professor": "faculty", "professors": "faculty", "offices": "office",
    "lecture": "lecture", "auditorium": "lecture",
    "休息室": "lounge", "教室": "classroom",
}
_STOPWORDS = {
    "the", "a", "an", "to", "of", "room", "get", "me", "take", "go", "find", "where", "is", "please",
    "how", "do", "i", "m", "s", "t", "im", "am", "are", "you", "can", "could", "would", "want", "need",
    "nearest", "closest", "in", "on", "at", "near", "next", "by", "from", "without", "with", "and",
    "my", "class", "floor", "building", "there", "it", "this", "that", "what", "which", "show", "way",
    "route", "path", "directions", "now", "here", "standing", "outside", "inside", "currently",
    # routing preferences, not room names
    "stairs", "stair", "steps", "elevator", "lift", "wheelchair", "accessible", "crutches", "stroller",
}


@dataclass(frozen=True)
class Candidate:
    node: str
    room: str | None
    floor: int
    label: str
    score: float
    reason: str


@dataclass
class LocateResult:
    # exact | ambiguous | not_found | floor_mismatch | unmapped | unknown_building | empty
    # unmapped: a real campus room on a floor (or in a building) not on the indoor map yet.
    status: str
    query: str
    message: str
    normalized: str | None = None
    candidates: list[Candidate] = field(default_factory=list)
    needs_confirmation: bool = True
    building: str | None = None  # campus building id, e.g. "F" or "MAIN", when known
    floor: int | None = None  # floor the room number (or the single candidate) is on


@dataclass(frozen=True)
class RoomMatch:
    room: Room
    score: float
    reason: str


def parse_floor(text: str) -> int | None:
    for pattern in _FLOOR_PATTERNS:
        match = pattern.search(text)
        if match:
            return int(match.group(1))
    return None


def room_tokens(text: str) -> list[str]:
    """Room numbers in free text, normalized with common OCR fixes (O->0, I->1...).
    A suffix letter is kept: "F-930A" -> "F930A"."""
    found = []
    for letter, digits, suffix in _ROOM_TOKEN.findall(text):
        if sum(ch.isdigit() for ch in digits) < 2:
            continue  # "BOSS" is not a room number
        token = letter.upper() + digits.translate(_OCR_DIGITS) + suffix.upper()
        if token not in found:
            found.append(token)
    return found


def _digits(number: str) -> str:
    """A room number without its building letter and suffix: '730A' -> '730'."""
    return number.rstrip(ascii_uppercase)


def _floor_of(number: str) -> int | None:
    """Floor from a room number without its building letter: '1205' -> 12, '730A' -> 7."""
    digits = _digits(number)
    return int(digits[:-2]) if len(digits) >= 3 and digits.isdigit() else None


def _edit_distance(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _candidate(graph: Graph, node_id: str, score: float, reason: str) -> Candidate:
    """label: 'F1205 Classroom', 'F1301', 'South Lounge' (no number on the door) or 'the elevator'."""
    node = graph.nodes[node_id]
    room = graph.room_at(node_id)
    if room:
        label = room.title if room.numbered else room.name
    else:
        label = graph.describe(node_id)
    return Candidate(node_id, room.id if room else None, node.floor, label, round(score, 2), reason)


def _where(graph: Graph, cand: Candidate) -> str:
    """The candidate inside a sentence: 'F1205 Classroom', 'the South Lounge', 'the elevator'."""
    room = graph.rooms.get(cand.room or "")
    return room.title if room else cand.label


def _similar_rooms(graph: Graph, token: str, floor: int | None, limit: int = 3) -> list[Room]:
    """Rooms the user is probably next to when a sign number isn't on the map:
    the nearest numbers below and above it, then one-character misreads."""
    number = int(_digits(token[1:]))
    rooms = [r for r in graph.rooms.values() if r.id[:1] == token[0] and r.id[1:].isdigit()]
    pool = [r for r in rooms if floor is None or r.floor == floor] or rooms

    def num(room: Room) -> int:
        return int(room.id[1:])

    below = max((r for r in pool if num(r) < number), key=num, default=None)
    above = min((r for r in pool if num(r) > number), key=num, default=None)
    picks = [r for r in (below, above) if r is not None]
    misreads = sorted((r for r in pool if _edit_distance(token, r.id) == 1), key=lambda r: abs(num(r) - number))
    picks += [r for r in misreads if r not in picks]
    return picks[:limit]


def _keywords(text: str) -> list[str]:
    words = re.findall(r"[a-z]+|[一-鿿]+", text.lower())
    out = []
    for word in words:
        if word in _STOPWORDS:
            continue
        out.append(_SYNONYMS.get(word, word))
    # Chinese has no spaces: also look for known Chinese synonyms inside longer runs.
    for zh, mapped in _SYNONYMS.items():
        if re.fullmatch(r"[一-鿿]+", zh) and zh in text and mapped not in out:
            out.append(mapped)
    return out


def find_rooms(
    graph: Graph, query: str, limit: int = 5, building: str | None = None, floor: int | None = None
) -> list[RoomMatch]:
    """Room database lookup by number, name or type (the agent's find_room tool).

    building: prefer this building's rooms ("restroom" in the Main Building); rooms in
    other buildings only come back when the building has no match.
    floor: the user's floor. Among equally good matches, rooms on that floor come
    first, then the nearest floors, so the limit never drops the restroom next door.
    """
    matches: dict[str, RoomMatch] = {}

    for token in room_tokens(query):
        key = graph.find_id(token)
        if key in graph.rooms:
            matches[key] = RoomMatch(graph.rooms[key], 1.0, "room number")

    bare_numbers = re.findall(r"(?<![A-Za-z0-9])(\d{3,4})(?![0-9])", query)
    for number in bare_numbers:
        for room in graph.rooms.values():
            # "531" finds S531A and S531B too: compare without the suffix letter.
            if room.numbered and _digits(room.id).endswith(number) and room.id not in matches:
                matches[room.id] = RoomMatch(room, 0.9, "room number")

    words = _keywords(query)
    if words:
        for room in graph.rooms.values():
            haystack = set(_keywords(f"{room.name} {room.type}")) | {room.type}
            hits = sum(1 for w in words if w in haystack)
            if hits:
                score = 0.4 + 0.5 * hits / len(words)
                if room.id not in matches or matches[room.id].score < score:
                    matches[room.id] = RoomMatch(room, round(score, 2), "name")

    def rank(m: RoomMatch) -> tuple[float, int, int, str]:
        away = abs(m.room.floor - floor) if floor is not None else 0
        return (-m.score, away, m.room.floor, m.room.id)

    ranked = sorted(matches.values(), key=rank)
    if building is not None:
        ranked = [m for m in ranked if m.room.building == building] or ranked
    return ranked[:limit]


def _landmark_nodes(graph: Graph, text: str) -> tuple[str, list[str]] | None:
    lowered = text.lower()
    # A landmark named on the map: "Stair A", "spiral staircase", "north elevator".
    named: dict[str, list[str]] = {}
    for node in graph.nodes.values():
        label = (node.label or "").lower()
        if node.type in ("stairs", "elevator", "escalator") and len(label) > 3 and label in lowered:
            named.setdefault(label, []).append(node.id)
    if named:
        phrase = max(named, key=len)
        return phrase, sorted(named[phrase], key=lambda nid: (graph.nodes[nid].floor, nid))
    for phrase, (node_type, side) in _LANDMARKS.items():
        if phrase in lowered:
            nodes = [
                n.id
                for n in graph.nodes.values()
                if n.type == node_type and (side is None or side in (n.label or "").lower())
            ]
            if nodes:
                return phrase, sorted(nodes, key=lambda nid: (graph.nodes[nid].floor, nid))
    return None


def _mapped_floors(graph: Graph, building: str) -> list[int]:
    return sorted({f.floor for f in graph.floors if f.building == building})


def _building_name(campus: Campus, building: str) -> str:
    known = campus.by_id(building)
    return known.name if known else f"building {building}"


def _examples(campus: Campus) -> str:
    """'F1205 (Fiterman Hall) or S410 (Main Building)'."""
    return " or ".join(f"{b.example_room} ({b.name})" for b in campus.buildings if b.example_room) or "F1205"


def _prefix_help(graph: Graph, campus: Campus) -> str:
    if not campus.buildings:
        return "Mapped buildings: " + ", ".join(sorted({f.building for f in graph.floors})) + "."
    parts = [
        f"{b.name} rooms start with {' or '.join(b.room_prefixes)}" + (f" (e.g. {b.example_room})" if b.example_room else "")
        for b in campus.buildings
    ]
    return "; ".join(parts) + "."


def _placed(graph: Graph, result: LocateResult) -> LocateResult:
    """Fill in building and floor when every candidate is on the same floor."""
    places = {(graph.nodes[c.node].building, c.floor) for c in result.candidates}
    if len(places) == 1:
        result.building, result.floor = places.pop()
    return result


def _unmapped(
    graph: Graph, query: str, shown: str, building: str, name: str, floor: int | None, normalized: str | None
) -> LocateResult:
    """A real campus room whose floor (or whole building) is not on the indoor map yet."""
    mapped = _mapped_floors(graph, building)
    if mapped:
        note = f"That floor isn't on the indoor map yet (mapped floors: {', '.join(map(str, mapped))})."
    else:
        note = "This building isn't on the indoor map yet."
    return LocateResult(
        "unmapped", query, f"{shown} is on floor {floor} ({name}). {note}", normalized, building=building, floor=floor
    )


def _complete_number(
    graph: Graph, campus: Campus, hinted: CampusBuilding | None, query: str, number: str
) -> str | LocateResult:
    """Room token for a number typed without its building letter, using the building
    the user picked: "1205" in Fiterman Hall -> "F1205". Asks for the letter when that
    is ambiguous (the Main Building has N and S rooms)."""
    if hinted is None:
        return LocateResult("not_found", query, f"Add the letter from the door sign, e.g. {_examples(campus)}.")
    if len(hinted.room_prefixes) == 1:
        return hinted.room_prefixes[0] + number
    on_map = [p + number for p in hinted.room_prefixes if graph.find_id(p + number) in graph.rooms or _suffix_rooms(graph, p + number)]
    if len(on_map) == 1:
        return on_map[0]
    floor = _floor_of(number)
    if floor not in _mapped_floors(graph, hinted.id):
        # Every prefix of this building puts the number on the same floor, so the floor is known.
        return _unmapped(graph, query, f"Room {number}", hinted.id, hinted.name, floor, None)
    letters = " or ".join(hinted.room_prefixes)
    return LocateResult(
        "not_found",
        query,
        f"{hinted.name} room numbers start with {letters}. Type the whole number from the sign, e.g. {hinted.example_room}.",
        building=hinted.id,
        floor=floor,
    )


def _suffix_rooms(graph: Graph, token: str) -> list[Room]:
    """Rooms that differ from the token only by a suffix letter: 'S531' -> S531A, S531B."""
    return sorted(
        (r for r in graph.rooms.values() if r.numbered and len(r.id) == len(token) + 1 and r.id.startswith(token)),
        key=lambda r: r.id,
    )


def _locate_room(graph: Graph, campus: Campus, query: str, token: str, floor_hint: int | None) -> LocateResult:
    key = graph.find_id(token)
    base = token[:-1] if token[-1].isalpha() else None
    if key not in graph.rooms and base and graph.find_id(base) in graph.rooms:
        # F1330C is one of the offices in suite F1330 (Offices 1330A-N).
        suite = graph.rooms[graph.find_id(base)]
        cand = _candidate(graph, suite.entrance, 0.9, "suite")
        return LocateResult(
            "exact",
            query,
            f"{token} is part of {suite.title} on floor {suite.floor} ({_building_name(campus, suite.building)}). "
            "The map shows the suite's entrance.",
            token,
            [cand],
            building=suite.building,
            floor=suite.floor,
        )
    if key not in graph.rooms and not base and (suffixed := _suffix_rooms(graph, token)):
        cands = [_candidate(graph, r.entrance, 0.9, "room number") for r in suffixed]
        return _placed(
            graph,
            LocateResult(
                "ambiguous",
                query,
                f"There are several rooms {token}: {', '.join(r.id for r in suffixed)}. Which one is on the sign?",
                token,
                cands,
            ),
        )
    if key in graph.rooms:
        room = graph.rooms[key]
        cand = _candidate(graph, room.entrance, 1.0, "door sign")
        name = _building_name(campus, room.building)
        if floor_hint is not None and floor_hint != room.floor:
            return LocateResult(
                "floor_mismatch",
                query,
                f"Room {room.id} is on floor {room.floor} ({name}), but you said floor {floor_hint}. "
                "Check the sign and the floor number before we route you.",
                token,
                [cand],
                building=room.building,
                floor=room.floor,
            )
        return LocateResult(
            "exact",
            query,
            f"You are next to {room.title} on floor {room.floor} ({name}).",
            token,
            [cand],
            building=room.building,
            floor=room.floor,
        )

    owner = campus.for_prefix(token[0])
    building = owner.id if owner else token[0] if token[0] in {f.building for f in graph.floors} else None
    if building is None:
        return LocateResult(
            "unknown_building",
            query,
            f"No campus building has room numbers starting with {token[0]}. {_prefix_help(graph, campus)}",
            token,
        )
    name = owner.name if owner else f"building {building}"
    floor = _floor_of(token[1:])
    if floor not in _mapped_floors(graph, building):
        return _unmapped(graph, query, token, building, name, floor, token)

    similar_to = floor_hint if floor_hint is not None else floor
    similar = [_candidate(graph, r.entrance, 0.5, "similar number") for r in _similar_rooms(graph, token, similar_to)]
    message = f"There is no room {token} on floor {floor} ({name})."
    if similar:
        message += f" Did you mean {' or '.join(c.room or c.label for c in similar[:2])}?"
    return LocateResult("not_found", query, message, token, similar, building=building, floor=floor)


def locate(
    graph: Graph,
    text: str,
    floor_hint: int | None = None,
    building_hint: str | None = None,
    campus: Campus | None = None,
) -> LocateResult:
    """Match a room number (typed, or read from a door-sign photo) or a landmark to map positions.

    The room number's letter decides the building and its digits the floor, so
    the result names both even when that floor is not mapped yet ("unmapped").
    building_hint, the building the user picked or their device suggested, only
    completes a number typed without its letter ("1205" -> "F1205").
    """
    campus = campus or Campus()
    hinted = campus.by_id(building_hint)
    query = (text or "").strip()
    if not query:
        example = hinted.example_room if hinted and hinted.example_room else "F1205"
        return LocateResult("empty", query, f"Type the number on the nearest door sign, e.g. {example}.")
    if floor_hint is None:
        floor_hint = parse_floor(query)

    tokens = room_tokens(query)
    if not tokens and campus.buildings:
        bare = _BARE_NUMBER.search(query)
        if bare:
            completed = _complete_number(graph, campus, hinted, query, bare.group(1) + bare.group(2).upper())
            if isinstance(completed, LocateResult):
                return completed
            tokens = [completed]
    if tokens:
        return _locate_room(graph, campus, query, tokens[0], floor_hint)

    landmark = _landmark_nodes(graph, query)
    if landmark:
        phrase, nodes = landmark
        if floor_hint is not None:
            nodes = [n for n in nodes if graph.nodes[n].floor == floor_hint] or nodes
        cands = [_candidate(graph, n, 0.8, "landmark") for n in nodes]
        if len(cands) == 1:
            c = cands[0]
            return _placed(graph, LocateResult("exact", query, f"You are at {_where(graph, c)} on floor {c.floor}.", phrase, cands))
        return _placed(
            graph,
            LocateResult(
                "ambiguous", query, f"Which {phrase}? Pick your floor, or scan the nearest door sign.", phrase, cands
            ),
        )

    rooms = find_rooms(graph, query, limit=3, building=hinted.id if hinted else None, floor=floor_hint)
    if rooms:
        cands = [_candidate(graph, m.room.entrance, m.score, "room name") for m in rooms]
        status = "exact" if len(cands) == 1 else "ambiguous"
        message = (
            f"You are near {_where(graph, cands[0])} on floor {cands[0].floor}."
            if status == "exact"
            else "Several rooms match. Which one are you next to?"
        )
        return _placed(graph, LocateResult(status, query, message, None, cands))

    return LocateResult(
        "not_found",
        query,
        f"No room number found in '{query}'. Type the number on the nearest door sign, e.g. {_examples(campus)}.",
    )
