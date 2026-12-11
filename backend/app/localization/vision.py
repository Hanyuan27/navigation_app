"""Read a door sign from a photo with the OpenAI Responses API.

OpenAI reads the text; matching it to the map (and catching misreads
or signs that are not on the map) is done by signs.locate(), and the user
confirms the result.
"""

from __future__ import annotations

from typing import Literal, TypeVar

from pydantic import BaseModel, ConfigDict, ValidationError

from ..llm import LLM, LLMUnavailable, output_text

SUPPORTED_MEDIA_TYPES = ("image/jpeg", "image/png", "image/webp")
PDF = "application/pdf"  # only where a caller allows it: syllabi are often shared as PDFs
Reading = TypeVar("Reading", bound=BaseModel)

SIGN_PROMPT = (
    "This photo was taken by someone standing in a corridor of a campus building. "
    "Read the room number on the door sign closest to the camera, exactly as printed "
    "(for example F1205), plus any other text on that sign. If no room number is readable, "
    "return an empty room_number and confidence low. Do not guess digits you cannot see."
)

class SignReading(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    room_number: str
    other_text: str
    confidence: Literal["high", "medium", "low"]


def read_door_sign(llm: LLM, image_base64: str, media_type: str) -> SignReading:
    return read_photo(llm, image_base64, media_type, SIGN_PROMPT, SignReading, "door_sign")


def read_photo(
    llm: LLM,
    image_base64: str,
    media_type: str,
    prompt: str,
    schema: type[Reading],
    schema_name: str,
    *,
    max_output_tokens: int = 1500,
    timeout: float = 30.0,
    pdf: bool = False,
) -> Reading:
    """Read a photo (or, with pdf=True, a PDF) into `schema` (strict JSON schema). Long
    readings, such as a whole class schedule, need more output tokens and time than one
    door sign."""
    if pdf and media_type == PDF:
        document = {"type": "input_file", "filename": "document.pdf", "file_data": f"data:{PDF};base64,{image_base64}"}
    elif media_type in SUPPORTED_MEDIA_TYPES:
        document = {"type": "input_image", "image_url": f"data:{media_type};base64,{image_base64}", "detail": "high"}
    elif pdf:
        raise ValueError("Unsupported file type. Use a JPEG, PNG or WebP image, or a PDF.")
    else:
        raise ValueError("Unsupported image type. Use JPEG, PNG or WebP.")

    output = llm.create(
        timeout=timeout,
        max_output_tokens=max_output_tokens,
        text={"format": {
            "type": "json_schema",
            "name": schema_name,
            "strict": True,
            "schema": schema.model_json_schema(),
        }},
        input=[
            {
                "role": "user",
                "content": [document, {"type": "input_text", "text": prompt}],
            }
        ],
    )
    try:
        return schema.model_validate_json(output_text(output))
    except ValidationError:
        raise LLMUnavailable("OpenAI did not return a usable photo reading") from None
