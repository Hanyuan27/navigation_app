import os

# Tests never call the OpenAI API: no key (set before app.main is imported, so
# backend/.env cannot supply one). Tests that exercise OpenAI fake its responses.
os.environ["OPENAI_API_KEY"] = ""

from pathlib import Path  # noqa: E402

import pytest  # noqa: E402

from app.campus import Campus, load_campus  # noqa: E402
from app.config import DEFAULT_CAMPUS_FILE, DEFAULT_DATA_DIR  # noqa: E402
from app.navigation.graph import Graph, load_graph  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session")
def graph() -> Graph:
    """The shipped 2-floor demo building (data/floors)."""
    return load_graph(DEFAULT_DATA_DIR)


@pytest.fixture(scope="session")
def doc_graph() -> Graph:
    """The design doc's A* demo graph (section 4)."""
    return load_graph(FIXTURES / "doc_demo")


@pytest.fixture(scope="session")
def campus() -> Campus:
    """data/campus.json: Fiterman Hall (F) and the Main Building (N, S)."""
    return load_campus(DEFAULT_CAMPUS_FILE)
