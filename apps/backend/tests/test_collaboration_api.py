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


def post_csrf(client: TestClient, url: str, payload: dict[str, object]):
    return client.post(
        url,
        json=payload,
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )


def test_comments_activity_and_notifications_are_scoped_and_mutable_by_owner(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    organization = post_csrf(
        client,
        "/api/v1/organizations",
        {"name": "Northstar"},
    ).json()
    project = post_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/projects",
        {"name": "Platform", "identifier": "PLAT"},
    ).json()
    task = post_csrf(
        client,
        f"/api/v1/projects/{project['id']}/tasks",
        {"title": "Prepare release notes"},
    ).json()
    owner_id = client.get("/api/v1/users/me").json()["id"]

    invited = post_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/invitations",
        {"email": "member@example.com", "role": "member"},
    ).json()
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "member@example.com")
    post_csrf(
        client,
        f"/api/v1/invitations/{invited['invitation_token']}/accept",
        {},
    )
    member_id = client.get("/api/v1/users/me").json()["id"]
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )
    post_csrf(
        client,
        f"/api/v1/projects/{project['id']}/members",
        {"user_id": member_id},
    )
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    client.post(
        "/api/v1/auth/login",
        json={"email": "member@example.com", "password": "correct-horse-battery"},
    )

    comment = post_csrf(
        client,
        f"/api/v1/tasks/{task['id']}/comments",
        {"body": f"Release notes are ready for @owner"},
    )
    assert comment.status_code == 201
    comment_id = comment.json()["id"]
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )

    other_user_edit = client.patch(
        f"/api/v1/comments/{comment_id}",
        json={"body": "Changed by someone else"},
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert other_user_edit.status_code == 404

    notifications = client.get("/api/v1/notifications")
    assert notifications.status_code == 200
    assert notifications.json()["unread_count"] >= 1
    assert any(
        notification["user_id"] == owner_id
        for notification in notifications.json()["items"]
    )
    mark_read = client.patch(
        f"/api/v1/notifications/{notifications.json()['items'][0]['id']}/read",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert mark_read.status_code == 200

    summary = client.get("/api/v1/dashboard/summary")
    assert summary.status_code == 200
    assert summary.json()["total_projects"] == 1
    assert summary.json()["total_tasks"] == 1


def test_comment_author_can_edit_and_delete_own_comment(client: TestClient) -> None:
    register_and_login(client, "owner@example.com")
    organization = post_csrf(
        client,
        "/api/v1/organizations",
        {"name": "Northstar"},
    ).json()
    project = post_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/projects",
        {"name": "Platform", "identifier": "PLAT"},
    ).json()
    task = post_csrf(
        client,
        f"/api/v1/projects/{project['id']}/tasks",
        {"title": "Prepare release notes"},
    ).json()
    comment = post_csrf(
        client,
        f"/api/v1/tasks/{task['id']}/comments",
        {"body": "Initial note"},
    ).json()

    edited = client.patch(
        f"/api/v1/comments/{comment['id']}",
        json={"body": "Updated note"},
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert edited.status_code == 200
    assert edited.json()["body"] == "Updated note"
    deleted = client.delete(
        f"/api/v1/comments/{comment['id']}",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/tasks/{task['id']}/comments").json() == []
