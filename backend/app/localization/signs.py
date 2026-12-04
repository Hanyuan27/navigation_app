"""Visual landmark localization without GPS (design doc section 5).

Door-sign text (typed by the user or read from a photo), QR codes and
landmark names are matched to map nodes. The result is always a list of
candidates for the user to confirm: a door sign only says the user is near
that room, not exactly where they stand or which way they face.

Also home of find_rooms(), the room database lookup behind the agent's
find_room tool.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlparse

from ..navigation.graph import Graph, Room

QR_PREFIX = "CUNYNAV:"

# A building letter followed by a room number, e.g. "F1205", "f-1205", "F 12O5".
_ROOM_TOKEN = re.compile(r"(?<![A-Za-z])([A-Za-z])\s*[-.]?\s*([0-9OoIlSBZG]{3,4})(?![0-9A-Za-z])")
_OCR_DIGITS = str.maketrans({"O": "0", "o": "0", "I": "1", "l": "1", "S": "5", "B": "8", "Z": "2", "G": "6"})
_FLOOR_PATTERNS = [
    re.compile(r"\b(?:floor|level|fl\.?)\s*(\d{1,2})\b", re.IGNORECASE),
    re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)\s*(?:floor|fl)\b", re.IGNORECASE),
    re.compile(r"(\d{1,2})\s*(?:楼|层)"),
]

_LANDMARKS = {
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
    status: str  # exact | ambiguous | not_found | floor_mismatch | unknown_building | empty
    query: str
    message: str
    normalized: str | None = None
    candidates: list[Candidate] = field(default_factory=list)
    needs_confirmation: bool = True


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
    """Room numbers in free text, normalized with common OCR fixes (O->0, I->1...)."""
    found = []
    for letter, digits in _ROOM_TOKEN.findall(text):
        if sum(ch.isdigit() for ch in digits) < 2:
            continue  # "BOSS" is not a room number
        token = letter.upper() + digits.translate(_OCR_DIGITS)
        if token not in found:
            found.append(token)
    return found


def _floor_of_number(token: str) -> int | None:
    digits = token[1:]
    return int(digits[:-2]) if len(digits) >= 3 and digits[:-2].isdigit() else None


def _edit_distance(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _candidate(graph: Graph, node_id: str, score: float, reason: str) -> Candidate:
    node = graph.nodes[node_id]
    room = graph.room_at(node_id)
    label = f"{room.id} {room.name}" if room and room.name != room.id else graph.describe(node_id)
    return Candidate(node_id, room.id if room else None, node.floor, label, round(score, 2), reason)


def _similar_rooms(graph: Graph, token: str, floor_hint: int | None, limit: int = 3) -> list[Room]:
    """Rooms the user is probably next to when a sign number isn't on the map:
    the nearest numbers below and above it, then one-character misreads."""
    number = int(token[1:])
    rooms = [r for r in graph.rooms.values() if r.id[:1] == token[0] and r.id[1:].isdigit()]
    pool = [r for r in rooms if floor_hint is None or r.floor == floor_hint] or rooms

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


def find_rooms(graph: Graph, query: str, limit: int = 5) -> list[RoomMatch]:
    """Room database lookup by number, name or type (the agent's find_room tool)."""
    matches: dict[str, RoomMatch] = {}

    for token in room_tokens(query):
        key = graph.find_id(token)
        if key in graph.rooms:
            matches[key] = RoomMatch(graph.rooms[key], 1.0, "room number")

    bare_numbers = re.findall(r"(?<![A-Za-z0-9])(\d{3,4})(?![0-9])", query)
    for number in bare_numbers:
        for room in graph.rooms.values():
            if room.id.endswith(number) and room.id not in matches:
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

    ranked = sorted(matches.values(), key=lambda m: (-m.score, m.room.floor, m.room.id))
    return ranked[:limit]


def _landmark_nodes(graph: Graph, text: str) -> tuple[str, list[str]] | None:
    lowered = text.lower()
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


def _qr_reference(text: str) -> str | None:
    if text.upper().startswith(QR_PREFIX):
        return text[len(QR_PREFIX):].strip()
    if text.lower().startswith(("http://", "https://")):
        values = parse_qs(urlparse(text).query).get("at")
        return values[0].strip() if values else ""
    return None


def locate(graph: Graph, text: str, floor_hint: int | None = None) -> LocateResult:
    """Match a door sign, QR payload or landmark to map positions."""
    query = (text or "").strip()
    if not query:
        return LocateResult("empty", query, "Type the number on the nearest door sign, e.g. F1205.")
    if floor_hint is None:
        floor_hint = parse_floor(query)

    qr_ref = _qr_reference(query)
    if qr_ref is not None:
        key = graph.find_id(qr_ref) if qr_ref else None
        if key is None:
            return LocateResult("not_found", query, f"This QR code points to '{qr_ref}', which is not on the map.")
        node_id = graph.resolve(key)
        cand = _candidate(graph, node_id, 1.0, "qr code")
        return LocateResult("exact", query, f"QR code: you are at {cand.label} (floor {cand.floor}).", key, [cand])

    tokens = room_tokens(query)
    if tokens:
        token = tokens[0]
        key = graph.find_id(token)
        if key in graph.rooms:
            room = graph.rooms[key]
            cand = _candidate(graph, room.entrance, 1.0, "door sign")
            if floor_hint is not None and floor_hint != room.floor:
                return LocateResult(
                    "floor_mismatch",
                    query,
                    f"Sign {room.id} is on floor {room.floor}, but you said floor {floor_hint}. "
                    "Check the sign and the floor number before we route you.",
                    token,
                    [cand],
                )
            return LocateResult("exact", query, f"You are next to {cand.label} on floor {room.floor}.", token, [cand])

        buildings = sorted({f.building for f in graph.floors})
        if token[0] not in buildings:
            mapped = ", ".join(f"{f.building}{f.floor}" for f in graph.floors)
            return LocateResult(
                "unknown_building",
                query,
                f"Building {token[0]} is not on the map yet (mapped floors: {mapped}).",
                token,
            )

        similar = [_candidate(graph, r.entrance, 0.5, "similar number") for r in _similar_rooms(graph, token, floor_hint)]
        number_floor = _floor_of_number(token)
        if number_floor is not None and number_floor not in graph.floor_numbers():
            message = f"There is no {token}: floor {number_floor} is not mapped yet."
        else:
            names = " or ".join(c.room or c.label for c in similar[:2])
            message = f"There is no room {token} on the map. Did you mean {names}?"
        return LocateResult("not_found", query, message, token, similar)

    landmark = _landmark_nodes(graph, query)
    if landmark:
        phrase, nodes = landmark
        if floor_hint is not None:
            nodes = [n for n in nodes if graph.nodes[n].floor == floor_hint] or nodes
        cands = [_candidate(graph, n, 0.8, "landmark") for n in nodes]
        if len(cands) == 1:
            c = cands[0]
            return LocateResult("exact", query, f"You are at {c.label} on floor {c.floor}.", phrase, cands)
        return LocateResult(
            "ambiguous", query, f"Which {phrase}? Pick your floor, or scan the nearest door sign.", phrase, cands
        )

    rooms = find_rooms(graph, query, limit=3)
    if rooms:
        cands = [_candidate(graph, m.room.entrance, m.score, "room name") for m in rooms]
        status = "exact" if len(cands) == 1 else "ambiguous"
        message = (
            f"You are near {cands[0].label} on floor {cands[0].floor}."
            if status == "exact"
            else "Several rooms match. Which one are you next to?"
        )
        return LocateResult(status, query, message, None, cands)

    return LocateResult(
        "not_found", query, f"No room number found in '{query}'. Type the number on the nearest door sign, e.g. F1205."
    )
