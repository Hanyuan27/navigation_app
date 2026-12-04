"""The navigation agent: tools, offline rules and the OpenAI tool loop
(driven by a scripted fake client, so no network is used)."""

import json

from app.agent import AgentContext, run_agent
from app.agent.tools import NavigationTools
from app.config import Settings
from app.llm import LLM, LLMUnavailable

F12_EAST_CORRIDOR = frozenset({"F12-C6", "F12-C7"})


def settings(mode: str) -> Settings:
    return Settings(data_dir=None, agent_mode=mode, model="gpt-5.4-mini", cors_origins=())  # type: ignore[arg-type]


def offline_llm() -> LLM:
    return LLM(settings("offline"))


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


# ----- offline agent ---------------------------------------------------------------
def test_offline_start_and_goal_in_one_message(graph):
    reply = run_agent(offline_llm(), AgentContext(graph), "I'm at F1205, take me to F1201", [])
    assert reply.mode == "offline"
    assert reply.plan is not None and reply.plan.path[0] == "F1205-D" and reply.plan.goal_room == "F1201"
    assert [t.tool for t in reply.trace] == ["locate_user", "find_room", "calculate_route", "validate_route"]


def test_offline_name_and_step_free_request(graph):
    ctx = AgentContext(graph, current_location="F1112")
    reply = run_agent(offline_llm(), ctx, "get me to the computer lab without stairs", [])
    assert reply.plan is not None
    assert reply.plan.goal_room == "F1207"
    assert reply.plan.accessible and reply.plan.validation.uses_elevator


def test_offline_picks_the_nearest_restroom(graph):
    reply = run_agent(offline_llm(), AgentContext(graph, current_location="F1101"), "where is the bathroom?", [])
    assert reply.plan is not None and reply.plan.goal_room == "F1106"


def test_offline_asks_for_location(graph):
    reply = run_agent(offline_llm(), AgentContext(graph), "take me to F1201", [])
    assert reply.plan is None
    assert reply.goal_room == "F1201"
    assert "Where are you" in reply.reply


def test_offline_wrong_sign_and_wrong_floor(graph):
    wrong_sign = run_agent(offline_llm(), AgentContext(graph), "I'm at F1209, take me to F1201", [])
    assert wrong_sign.plan is None and wrong_sign.location is not None
    assert wrong_sign.location.status == "not_found"

    wrong_floor = run_agent(offline_llm(), AgentContext(graph), "I'm at F1205 on floor 11, go to F1201", [])
    assert wrong_floor.plan is None and wrong_floor.location.status == "floor_mismatch"


def test_offline_unknown_destination(graph):
    reply = run_agent(offline_llm(), AgentContext(graph, current_location="F1205"), "take me to F1299", [])
    assert reply.plan is None
    assert "F1299" in reply.reply


def test_offline_reports_no_step_free_route(graph):
    ctx = AgentContext(graph, current_location="F1205", accessible=True, blocked={F12_EAST_CORRIDOR})
    reply = run_agent(offline_llm(), ctx, "take me to F1207", [])
    assert reply.plan is None
    assert "No step-free route" in reply.reply


def test_offline_landmark_start(graph):
    reply = run_agent(offline_llm(), AgentContext(graph), "I'm at the elevator on floor 11, take me to F1207", [])
    assert reply.plan is not None and reply.plan.start == "F11-ELEV"
    assert not reply.plan.accessible  # being at the elevator is not a step-free request


# ----- OpenAI Responses API tool loop (scripted, no network) -------------------
def call(call_id, name, arguments):
    return {"type": "function_call", "call_id": call_id, "name": name, "arguments": json.dumps(arguments)}


def answer(text, kind="output_text"):
    return {"type": "message", "role": "assistant", "content": [{"type": kind, "text": text}]}


class ScriptedLLM(LLM):
    def __init__(self, responses):
        super().__init__(settings("openai"))
        self.disabled_reason = None
        self.responses = iter(responses)
        self.requests = []

    def create(self, **params):
        self.requests.append({**params, "input": list(params["input"])})
        item = next(self.responses)
        if isinstance(item, Exception):
            raise item
        return item


def test_openai_loop_returns_the_selected_validated_route(graph):
    path = ["F1205-D", "F12-C6", "F12-C7", "F1207-D"]
    llm = ScriptedLLM([
        [call("t1", "find_room", {"query": "computer lab"})],
        [call("t2", "calculate_route", {"start": "F1205", "goal": "F1207", "accessible": False})],
        [call("t3", "calculate_route", {"start": "F1205", "goal": "F1201", "accessible": False})],
        [call("t4", "validate_route", {"path": path, "accessible": False})],
        [answer("Head along the corridor to F1207.")],
    ])
    reply = run_agent(llm, AgentContext(graph, current_location="F1205"), "computer lab please", [])

    assert reply.mode == "openai"
    assert reply.plan is not None and reply.plan.path == path
    assert reply.reply == "Head along the corridor to F1207."
    first = llm.requests[0]
    assert first["tools"][0]["type"] == "function" and first["tools"][0]["strict"]
    assert "Current location: F1205" in first["input"][-1]["content"]
    second = llm.requests[1]["input"]
    assert second[-2]["type"] == "function_call"
    assert second[-1]["type"] == "function_call_output" and second[-1]["call_id"] == "t1"


def test_openai_failure_falls_back_to_offline_rules(graph):
    llm = ScriptedLLM([LLMUnavailable("Could not reach OpenAI")])
    reply = run_agent(llm, AgentContext(graph), "I'm at F1205, take me to F1201", [])
    assert reply.mode == "offline"
    assert reply.plan is not None
    assert "OpenAI unavailable" in (reply.notice or "")


def test_openai_refusal_does_not_publish_a_candidate_route(graph):
    llm = ScriptedLLM([
        [call("t1", "calculate_route", {"start": "F1205", "goal": "F1201", "accessible": False})],
        [answer("Cannot help", kind="refusal")],
    ])
    reply = run_agent(llm, AgentContext(graph), "Something off-topic.", [])
    assert reply.mode == "openai" and reply.plan is None
