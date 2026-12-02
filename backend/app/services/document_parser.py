"""경량 참고 문서 파싱 서비스 (PDF · DOCX · HWP · HWPX · TXT)"""

from pathlib import Path

SUPPORTED_DOC_EXTENSIONS = {".pdf", ".docx", ".hwp", ".hwpx", ".txt", ".md"}
MAX_DOC_SIZE_BYTES = 15 * 1024 * 1024


def extract_document_text(file_name: str, file_bytes: bytes) -> str:
    """업로드된 학교 참고 문서에서 순수 텍스트 추출 (외부 오피스 프로그램 불필요)"""
    ext = Path(file_name).suffix.lower()
    if ext not in SUPPORTED_DOC_EXTENSIONS:
        raise ValueError(f"지원하지 않는 문서 형식입니다: {ext}")

    if ext in {".txt", ".md"}:
        for enc in ("utf-8", "cp949", "euc-kr"):
            try:
                return file_bytes.decode(enc).strip()
            except UnicodeDecodeError:
                continue
        return file_bytes.decode("utf-8", errors="ignore").strip()

    # TODO(B2/A2): pymupdf(PDF), python-docx(DOCX), syhwp(HWP/HWPX) 실파싱 연결
    raise NotImplementedError(f"TODO: parser integration for {ext}")
