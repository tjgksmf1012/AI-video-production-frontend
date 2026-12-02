"""LLM 대본/씬 분할 프로바이더 어댑터 (Structured Output JSON)"""

from typing import Protocol


class LLMProvider(Protocol):
    def generate_scene_script(
        self,
        title: str,
        purpose: str,
        duration_sec: int,
        manual_script: str | None = None,
    ) -> dict:
        ...
