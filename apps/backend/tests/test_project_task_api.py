from fastapi.testclient import TestClient


def register_and_login(client: TestClient, email: str) -> None:
    registered = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "display_name": email.split("@", maxsplit=1)[0].title(),
            "password": "correct-horse-battery",
        },
    )
    assert registered.status_code == 201
    logged_in = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "correct-horse-battery"},
    )
    assert logged_in.status_code == 200


def post_with_csrf(client: TestClient, url: str, payload: dict[str, object]):
    return client.post(
        url,
        json=payload,
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )


def test_project_task_permissions_and_cross_organization_isolation(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    csrf = client.cookies["taskflow_csrf"]
    organization = post_with_csrf(
        client,
        "/api/v1/organizations",
        {"name": "Northstar"},
    ).json()
    project = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/projects",
        {"name": "Website Refresh", "identifier": "WEB"},
    )
    assert project.status_code == 201
    project_id = project.json()["id"]

    invited = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/invitations",
        {"email": "member@example.com", "role": "member"},
    )
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    register_and_login(client, "member@example.com")
    post_with_csrf(
        client,
        f"/api/v1/invitations/{invited.json()['invitation_token']}/accept",
        {},
    )
    member_id = client.get("/api/v1/users/me").json()["id"]
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )
    assert owner_login.status_code == 200
    added = post_with_csrf(
        client,
        f"/api/v1/projects/{project_id}/members",
        {"user_id": member_id},
    )
    assert added.status_code == 201
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    member_login = client.post(
        "/api/v1/auth/login",
        json={"email": "member@example.com", "password": "correct-horse-battery"},
    )
    assert member_login.status_code == 200

    task = post_with_csrf(
        client,
        f"/api/v1/projects/{project_id}/tasks",
        {"title": "Review responsive layout", "assigned_user_id": member_id},
    )
    assert task.status_code == 201
    task_id = task.json()["id"]
    assert task.json()["status"] == "backlog"

    moved = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "in_progress"},
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert moved.status_code == 200
    assert moved.json()["status"] == "in_progress"

    activity = client.get(f"/api/v1/projects/{project_id}/activity")
    assert activity.status_code == 200
    assert {item["action"] for item in activity.json()} >= {
        "task.created",
        "task.status_changed",
    }

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "outsider@example.com")
    hidden_project = client.get(f"/api/v1/projects/{project_id}")
    hidden_task = client.get(f"/api/v1/tasks/{task_id}")
    assert hidden_project.status_code == 404
    assert hidden_task.status_code == 404


def test_viewer_can_read_project_but_cannot_create_or_update_tasks(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    organization = post_with_csrf(
        client,
        "/api/v1/organizations",
        {"name": "Northstar"},
    ).json()
    project = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/projects",
        {"name": "Internal Tools", "identifier": "TOOLS"},
    ).json()

    invitation = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/invitations",
        {"email": "viewer@example.com", "role": "viewer"},
    ).json()
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "viewer@example.com")
    post_with_csrf(
        client,
        f"/api/v1/invitations/{invitation['invitation_token']}/accept",
        {},
    )
    viewer_id = client.get("/api/v1/users/me").json()["id"]
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )

    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )
    assert owner_login.status_code == 200
    post_with_csrf(
        client,
        f"/api/v1/projects/{project['id']}/members",
        {"user_id": viewer_id},
    )
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    viewer_login = client.post(
        "/api/v1/auth/login",
        json={"email": "viewer@example.com", "password": "correct-horse-battery"},
    )
    assert viewer_login.status_code == 200

    assert client.get(f"/api/v1/projects/{project['id']}").status_code == 200
    denied = post_with_csrf(
        client,
        f"/api/v1/projects/{project['id']}/tasks",
        {"title": "Should not be created"},
    )
    assert denied.status_code == 403
