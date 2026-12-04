"""Read a door sign from a photo with Claude's vision (design doc section 5).

Claude only reads the text; matching it to the map (and catching misreads
or signs that are not on the map) is done by signs.locate(), and the user
confirms the result.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from ..llm import LLM, ClaudeUnavailable

SUPPORTED_MEDIA_TYPES = ("image/jpeg", "image/png", "image/gif", "image/webp")

SIGN_PROMPT = (
    "This photo was taken by someone standing in a corridor of a campus building. "
    "Read the room number on the door sign closest to the camera, exactly as printed "
    "(for example F1205), plus any other text on that sign. If no room number is readable, "
    "return an empty room_number and confidence low. Do not guess digits you cannot see."
)

SIGN_SCHEMA = {
    "type": "object",
    "properties": {
        "room_number": {"type": "string", "description": "Room number as printed, or empty"},
        "other_text": {"type": "string", "description": "Other text on the same sign"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    },
    "required": ["room_number", "other_text", "confidence"],
    "additionalProperties": False,
}


@dataclass(frozen=True)
class SignReading:
    room_number: str
    other_text: str
    confidence: str


def read_door_sign(llm: LLM, image_base64: str, media_type: str) -> SignReading:
    if media_type not in SUPPORTED_MEDIA_TYPES:
        raise ValueError(f"Unsupported image type {media_type}; use JPEG, PNG, GIF or WebP.")

    response = llm.create(
        max_tokens=4096,
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": SIGN_SCHEMA}},
        messages=[
            {
                "role": "user",
                "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": image_base64}},
                    {"type": "text", "text": SIGN_PROMPT},
                ],
            }
        ],
    )
    if response.stop_reason == "refusal":
        raise ClaudeUnavailable("Claude declined to read this image")
    if response.stop_reason == "max_tokens":
        raise ClaudeUnavailable("Claude's answer was cut off; try again")

    text = next((block.text for block in response.content if block.type == "text"), "")
    data = json.loads(text)
    return SignReading(
        room_number=str(data.get("room_number", "")).strip(),
        other_text=str(data.get("other_text", "")).strip(),
        confidence=str(data.get("confidence", "low")),
    )
