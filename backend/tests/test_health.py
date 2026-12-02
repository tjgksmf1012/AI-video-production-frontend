from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_check() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_meta_options_endpoint() -> None:
    resp = client.get("/api/v1/meta/options")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["tts_voices"]) >= 3
    assert len(data["subtitle_styles"]) == 3
    assert len(data["reject_reasons"]) >= 4


def test_openapi_schema_generates() -> None:
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    assert resp.json()["info"]["title"] == "Admission Shorts Studio API"
