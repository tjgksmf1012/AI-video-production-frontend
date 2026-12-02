"""한국어 TTS 프로바이더 어댑터 (12/4 PoC: Google Cloud Chirp 3 HD vs Naver Clova Voice)"""

from typing import Protocol


class TTSProvider(Protocol):
    def synthesize(self, text_ko: str, voice_code: str) -> tuple[bytes, int]:
        """(오디오 바이트, 재생 길이 ms) 반환"""
        ...
