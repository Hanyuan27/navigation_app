import os
from pathlib import Path

FIXTURES = Path(__file__).parent / "fixtures"

# Tests never call the OpenAI API: no key (set before app.main is imported, so
# backend/.env cannot supply one). Tests that exercise OpenAI fake its responses.
os.environ["OPENAI_API_KEY"] = ""
# The API tests run against the fictional two-floor demo building, which has the
# cross-floor stairs and elevator the routing tests need. The traced floors in
# data/floors are tested through the shipped_graph fixture.
os.environ["NAV_DATA_DIR"] = str(FIXTURES / "demo_floors")

import pytest  # noqa: E402

from app.campus import Campus, load_campus  # noqa: E402
from app.config import DEFAULT_CAMPUS_FILE, DEFAULT_DATA_DIR  # noqa: E402
from app.navigation.graph import Graph, load_graph  # noqa: E402


@pytest.fixture(scope="session")
def graph() -> Graph:
    """The fictional 2-floor demo building (tests/fixtures/demo_floors): Fiterman Hall
    floors 11 and 12 with stairs and an elevator between them."""
    return load_graph(FIXTURES / "demo_floors")


@pytest.fixture(scope="session")
def shipped_graph() -> Graph:
    """The Fiterman Hall and Main Building maps shipped in data/floors."""
    return load_graph(DEFAULT_DATA_DIR)


@pytest.fixture(scope="session")
def doc_graph() -> Graph:
    """The design doc's A* demo graph (section 4)."""
    return load_graph(FIXTURES / "doc_demo")


@pytest.fixture(scope="session")
def campus() -> Campus:
    """data/campus.json: Fiterman Hall (F) and the Main Building (N, S)."""
    return load_campus(DEFAULT_CAMPUS_FILE)
