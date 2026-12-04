"""The navigation agent: tools and the OpenAI tool loop (driven by a scripted
fake client, so no network is used). There is no offline agent: without
OpenAI, run_agent raises and the API answers 503."""

import json

import pytest

from app.agent import AgentContext, run_agent
from app.agent.tools import NavigationTools
from app.config import Settings
from app.llm import LLM, LLMUnavailable

F12_EAST_CORRIDOR = frozenset({"F12-C6", "F12-C7"})


def settings() -> Settings:
    return Settings(data_dir=None, model="gpt-5.4-mini", cors_origins=())  # type: ignore[arg-type]


# ----- tools -----------------------------------------------------------------
def test_tools_record_a_trace(graph):
    tools = NavigationTools(AgentContext(graph))
    assert tools.find_room("computer lab")["matches"][0]["room"] == "F1207"
    route, is_error = tools.calculate_route("F1205", "F1207", accessible=False)
    assert not is_error and route["distance_m"] == 13.0
    assert tools.validate_route(route["path"], accessible=False)["valid"]
    assert [t.tool for t in tools.trace] == ["find_room", "calculate_route", "validate_route"]


def test_validate_route_catches_an_invented_path(graph):
    tools = NavigationTools(AgentContext(graph))
    result = tools.validate_route(["F1205-D", "F1201-D"], accessible=False)
    assert not result["valid"]
    assert "not directly connected" in result["issues"][0]


def test_app_step_free_setting_overrides_the_model(graph):
    tools = NavigationTools(AgentContext(graph, accessible=True))
    route, _ = tools.calculate_route("F1112", "F1207", accessible=False)
    assert route["accessible"] and route["uses_elevator"] and not route["uses_stairs"]
    assert "step-free" in route["note"]


def test_execute_rejects_bad_input(graph):
    tools = NavigationTools(AgentContext(graph))
    assert tools.execute("calculate_route", {"start": "F1205"})[1] is True
    assert tools.execute("teleport", {})[1] is True


# ----- locate_user: building and floor from the room number ---------------------
def test_locate_user_reports_building_and_floor(graph, campus):
    tools = NavigationTools(AgentContext(graph, campus=campus))
    mapped = tools.locate_user("F1205")
    assert (mapped["status"], mapped["building"], mapped["floor"]) == ("exact", "F", 12)
    main_building = tools.locate_user("S410")
    assert (main_building["status"], main_building["building"], main_building["floor"]) == ("unmapped", "MAIN", 4)
    assert main_building["candidates"] == []


def test_locate_user_completes_a_bare_number_from_the_chosen_building(graph, campus):
    tools = NavigationTools(AgentContext(graph, campus=campus, building="F"))
    result = tools.locate_user("1205")
    assert result["status"] == "exact" and result["candidates"][0]["room"] == "F1205"


# ----- OpenAI Responses API tool loop (scripted, no network) -------------------
def call(call_id, name, arguments):
    return {"type": "function_call", "call_id": call_id, "name": name, "arguments": json.dumps(arguments)}


def answer(text, kind="output_text"):
    return {"type": "message", "role": "assistant", "content": [{"type": kind, "text": text}]}


class ScriptedLLM(LLM):
    def __init__(self, responses):
        super().__init__(settings())
        self.disabled_reason = None
        self.responses = iter(responses)
        self.requests = []

    def create(self, **params):
        self.requests.append({**params, "input": list(params["input"])})
        item = next(self.responses)
        if isinstance(item, Exception):
            raise item
        return item


def test_openai_loop_returns_the_selected_validated_route(graph, campus):
    path = ["F1205-D", "F12-C6", "F12-C7", "F1207-D"]
    llm = ScriptedLLM([
        [call("t1", "find_room", {"query": "computer lab"})],
        [call("t2", "calculate_route", {"start": "F1205", "goal": "F1207", "accessible": False})],
        [call("t3", "calculate_route", {"start": "F1205", "goal": "F1201", "accessible": False})],
        [call("t4", "validate_route", {"path": path, "accessible": False})],
        [answer("Head along the corridor to F1207.")],
    ])
    ctx = AgentContext(graph, current_location="F1205", campus=campus, building="F")
    reply = run_agent(llm, ctx, "computer lab please", [])

    assert reply.plan is not None and reply.plan.path == path
    assert reply.reply == "Head along the corridor to F1207."
    first = llm.requests[0]
    assert first["tools"][0]["type"] == "function" and first["tools"][0]["strict"]
    assert "Current location: F1205" in first["input"][-1]["content"]
    assert "Building the user chose: Fiterman Hall" in first["input"][-1]["content"]
    second = llm.requests[1]["input"]
    assert second[-2]["type"] == "function_call"
    assert second[-1]["type"] == "function_call_output" and second[-1]["call_id"] == "t1"


def test_without_openai_the_agent_raises(graph):
    llm = LLM(settings())  # conftest leaves OPENAI_API_KEY empty
    assert not llm.available
    with pytest.raises(LLMUnavailable, match="OPENAI_API_KEY"):
        run_agent(llm, AgentContext(graph), "I'm at F1205, take me to F1201", [])


def test_openai_failure_is_not_hidden(graph):
    llm = ScriptedLLM([LLMUnavailable("could not reach OpenAI")])
    with pytest.raises(LLMUnavailable, match="could not reach OpenAI"):
        run_agent(llm, AgentContext(graph), "I'm at F1205, take me to F1201", [])


def test_openai_refusal_does_not_publish_a_candidate_route(graph):
    llm = ScriptedLLM([
        [call("t1", "calculate_route", {"start": "F1205", "goal": "F1201", "accessible": False})],
        [answer("Cannot help", kind="refusal")],
    ])
    reply = run_agent(llm, AgentContext(graph), "Something off-topic.", [])
    assert reply.plan is None and reply.reply.startswith("Sorry")
