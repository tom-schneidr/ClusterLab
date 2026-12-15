"""One explicit step per request. The client keeps the last successful step."""

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from clusterlab import llm
from clusterlab.config import load_settings

router = APIRouter(prefix="/api/compare")


class Step(BaseModel):
    stage: Literal["work", "critique", "revision"]
    task: str = Field(min_length=1, max_length=32000)
    draft: str = Field(default="", max_length=64000)
    critique: str = Field(default="", max_length=64000)
    demo: bool = False


@router.get("")
def options():
    settings = load_settings()
    return {"live": settings.llm_mode == "live", "model": settings.freerouter_model, "example": llm.DEMO_TASK}


@router.post("")
def execute(step: Step):
    if step.demo:
        if step.task != llm.DEMO_TASK:
            raise HTTPException(422, "The scripted example only supports the sample task.")
        return {"text": llm.DEMO_RESPONSES[step.stage]}
    if not options()["live"]:
        raise HTTPException(409, "Restart without --offline-demo to use your provider.")
    instructions = {
        "work": "Answer the request directly. Return only the draft.",
        "critique": "Review the draft against the request. Give specific corrections. "
        "If no changes are needed, reply with exactly KEEP. Otherwise start with REVISE: followed by your feedback.",
        "revision": "Rewrite the draft using the review. Preserve facts and limits. Return only the revised answer.",
    }
    messages = [{"role": "system", "content": instructions[step.stage]}, {"role": "user", "content": step.task}]
    if step.stage != "work":
        if not step.draft.strip():
            raise HTTPException(422, "Generate a draft first.")
        messages.append({"role": "assistant", "content": step.draft})
        if step.stage == "critique":
            messages.append({"role": "user", "content": "Review the preceding draft now."})
        else:
            if not step.critique.strip():
                raise HTTPException(422, "A review is required.")
            messages.append({"role": "user", "content": "Revise using this feedback:\n" + step.critique})
    result = llm.call_llm(messages)
    if result.error or not isinstance(result.content, str) or not result.content.strip():
        raise HTTPException(502, "No usable response. Check your provider URL, credentials and model, then retry.")
    text = result.content.strip()
    if step.stage == "critique":
        if text == "KEEP":
            return {"text": "No changes suggested.", "keep": True}
        prefix, _, feedback = text.partition(":")
        if prefix != "REVISE" or not feedback.strip():
            raise HTTPException(502, "The reviewer returned an unreadable decision. Retry the review.")
        text = feedback.strip()
    return {"text": text}
