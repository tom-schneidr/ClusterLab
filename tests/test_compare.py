from fastapi.testclient import TestClient

from clusterlab import llm
from clusterlab.app_factory import create_app


def test_compare_steps(tmp_path, monkeypatch):
    monkeypatch.setenv("CLUSTERLAB_LLM_MODE", "live")
    client = TestClient(create_app(data_dir=tmp_path))
    endpoint = "/api/compare"
    messages = []
    outputs = iter(["Draft", "KEEP", "unreadable", "REVISE: Check totals", "Fixed"])

    def respond(prompt):
        messages.append(prompt)
        return llm.LlmResult(content=next(outputs))

    monkeypatch.setattr(llm, "call_llm", respond)
    step = {"task": "Add these numbers", "stage": "work"}
    step["draft"] = client.post(endpoint, json=step).json()["text"]
    step["stage"] = "critique"
    assert client.post(endpoint, json=step).json()["keep"]
    assert client.post(endpoint, json=step).status_code == 502
    step["critique"] = client.post(endpoint, json=step).json()["text"]
    step["stage"] = "revision"
    assert client.post(endpoint, json=step).json()["text"] == "Fixed"
    assert messages[-1][2]["content"] == "Draft"
    assert "Check totals" in messages[-1][-1]["content"]


def test_example_is_offline(tmp_path, monkeypatch):
    monkeypatch.setenv("CLUSTERLAB_LLM_MODE", "offline-demo")
    client = TestClient(create_app(data_dir=tmp_path))
    endpoint = "/api/compare"
    step = {"task": llm.DEMO_TASK, "stage": "work"}
    assert client.post(endpoint, json=step).status_code == 409
    step["demo"] = True
    assert "5000" in client.post(endpoint, json=step).json()["text"]
    assert "Draft &amp; review" in client.get("/").text
    assert "Topology" in client.get("/advanced").text
