from fastapi.testclient import TestClient

from app.main import app


def test_api_health_reports_service_and_api_version() -> None:
    response = TestClient(app).get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "taskflow-api",
        "api_version": "v1",
    }
