"""The navigation agent: tools, offline rules and the Claude tool loop
(driven by a scripted fake client, so no network is used)."""

from types import SimpleNamespace

import anthropic

from app.agent import AgentContext, run_agent
from app.agent.tools import NavigationTools
from app.config import Settings
from app.llm import LLM

F12_EAST_CORRIDOR = frozenset({"F12-C6", "F12-C7"})


def settings(mode: str) -> Settings:
    return Settings(data_dir=None, agent_mode=mode, model="claude-opus-5-5", effort="low", cors_origins=())  # type: ignore[arg-type]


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


# ----- Claude tool loop with a scripted client ------------------------------------
def block(kind, **fields):
    return SimpleNamespace(type=kind, **fields)


def response(stop_reason, *content):
    return SimpleNamespace(stop_reason=stop_reason, content=list(content))


class ScriptedLLM(LLM):
    """LLM whose create() replays canned responses and records requests."""

    def __init__(self, responses):
        super().__init__(settings("claude"))
        self.responses = list(responses)
        self.requests = []

    def create(self, **params):
        self.requests.append({**params, "messages": list(params["messages"])})  # snapshot: the loop appends
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def test_claude_loop_runs_tools_and_returns_the_a_star_route(graph):
    path = ["F1205-D", "F12-C6", "F12-C7", "F1207-D"]
    llm = ScriptedLLM(
        [
            response(
                "tool_use",
                block("thinking", thinking="", signature="sig"),
                block("tool_use", id="t1", name="find_room", input={"query": "computer lab"}),
            ),
            response(
                "tool_use",
                block("tool_use", id="t2", name="calculate_route", input={"start": "F1205", "goal": "F1207", "accessible": False}),
            ),
            response("tool_use", block("tool_use", id="t3", name="validate_route", input={"path": path, "accessible": False})),
            response("end_turn", block("text", text="Head along the corridor; F1207 is 12 m away.")),
        ]
    )
    reply = run_agent(llm, AgentContext(graph, current_location="F1205"), "computer lab please", [])

    assert reply.mode == "claude"
    assert reply.reply.startswith("Head along the corridor")
    assert reply.plan is not None and reply.plan.path == path
    assert [t.tool for t in reply.trace] == ["find_room", "calculate_route", "validate_route"]

    first = llm.requests[0]
    assert first["tools"][0]["strict"] is True
    assert "Current location: F1205" in first["messages"][-1]["content"]
    # Each tool result goes back in one user message, after the unchanged assistant turn.
    second = llm.requests[1]["messages"]
    assert second[-2]["role"] == "assistant" and second[-2]["content"][0].type == "thinking"
    assert second[-1]["content"][0]["tool_use_id"] == "t1"


def test_claude_failure_falls_back_to_offline_rules(graph):
    request = SimpleNamespace(method="POST", url="https://api.anthropic.com/v1/messages")
    llm = ScriptedLLM([anthropic.APIConnectionError(request=request)])  # type: ignore[arg-type]
    reply = run_agent(llm, AgentContext(graph), "I'm at F1205, take me to F1201", [])
    assert reply.mode == "offline"
    assert reply.plan is not None
    assert "Claude unavailable" in (reply.notice or "")


def test_claude_refusal_returns_no_route(graph):
    llm = ScriptedLLM([response("refusal")])
    reply = run_agent(llm, AgentContext(graph), "something off-topic", [])
    assert reply.mode == "claude" and reply.plan is None
