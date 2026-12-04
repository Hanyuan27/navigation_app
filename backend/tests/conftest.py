import os

# Tests never call the OpenAI API (set before app.main is imported).
os.environ["NAV_AGENT_MODE"] = "offline"

from pathlib import Path  # noqa: E402

import pytest  # noqa: E402

from app.config import DEFAULT_DATA_DIR  # noqa: E402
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
