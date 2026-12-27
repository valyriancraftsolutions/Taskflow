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


def test_owner_can_create_team_and_add_only_organization_members(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    organization = post_with_csrf(
        client, "/api/v1/organizations", {"name": "Northstar"}
    ).json()
    organization_id = organization["id"]
    invitation = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization_id}/invitations",
        {"email": "member@example.com", "role": "member"},
    ).json()

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "member@example.com")
    accepted = post_with_csrf(
        client,
        f"/api/v1/invitations/{invitation['invitation_token']}/accept",
        {},
    )
    assert accepted.status_code == 200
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

    created = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization_id}/teams",
        {"name": "Engineering"},
    )
    assert created.status_code == 201
    team = created.json()
    assert team["name"] == "Engineering"
    assert team["member_count"] == 0

    added = post_with_csrf(
        client,
        f"/api/v1/teams/{team['id']}/members",
        {"user_id": member_id},
    )
    assert added.status_code == 201
    assert added.json()["user_id"] == member_id

    teams = client.get(f"/api/v1/organizations/{organization_id}/teams")
    assert teams.status_code == 200
    assert teams.json() == [
        {
            "id": team["id"],
            "name": "Engineering",
            "member_count": 1,
            "created_at": team["created_at"],
        }
    ]
    members = client.get(f"/api/v1/teams/{team['id']}/members")
    assert members.status_code == 200
    assert [item["user_id"] for item in members.json()] == [member_id]

    second_organization = post_with_csrf(
        client, "/api/v1/organizations", {"name": "Southstar"}
    ).json()
    other_team = post_with_csrf(
        client,
        f"/api/v1/organizations/{second_organization['id']}/teams",
        {"name": "Support"},
    )
    assert other_team.status_code == 201

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    member_login = client.post(
        "/api/v1/auth/login",
        json={"email": "member@example.com", "password": "correct-horse-battery"},
    )
    assert member_login.status_code == 200
    denied = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization_id}/teams",
        {"name": "Unauthorized"},
    )
    assert denied.status_code == 403
    assert client.get(f"/api/v1/organizations/{organization_id}/teams").status_code == 200
    assert client.get(f"/api/v1/teams/{team['id']}/members").status_code == 200

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )
    assert owner_login.status_code == 200
    renamed = client.patch(
        f"/api/v1/teams/{team['id']}",
        json={"name": "Platform Engineering"},
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert renamed.status_code == 200
    removed = client.delete(
        f"/api/v1/teams/{team['id']}/members/{member_id}",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert removed.status_code == 204
    deleted = client.delete(
        f"/api/v1/teams/{team['id']}",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/teams/{team['id']}/members").status_code == 404


def test_team_management_requires_admin_and_hides_teams_across_organizations(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    organization = post_with_csrf(
        client, "/api/v1/organizations", {"name": "Northstar"}
    ).json()
    other_organization = post_with_csrf(
        client, "/api/v1/organizations", {"name": "Southstar"}
    ).json()
    created = post_with_csrf(
        client,
        f"/api/v1/organizations/{organization['id']}/teams",
        {"name": "Design"},
    )
    assert created.status_code == 201
    team_id = created.json()["id"]
    other_team = post_with_csrf(
        client,
        f"/api/v1/organizations/{other_organization['id']}/teams",
        {"name": "Support"},
    )
    assert other_team.status_code == 201

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "outsider@example.com")
    outsider_id = client.get("/api/v1/users/me").json()["id"]
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner@example.com", "password": "correct-horse-battery"},
    )
    assert owner_login.status_code == 200
    cannot_add_outsider = post_with_csrf(
        client,
        f"/api/v1/teams/{team_id}/members",
        {"user_id": outsider_id},
    )
    assert cannot_add_outsider.status_code == 404

    outsider_login = client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    assert outsider_login.status_code == 204
    outsider_login = client.post(
        "/api/v1/auth/login",
        json={"email": "outsider@example.com", "password": "correct-horse-battery"},
    )
    assert outsider_login.status_code == 200
    assert client.get(f"/api/v1/teams/{team_id}/members").status_code == 404
    assert client.get(
        f"/api/v1/organizations/{organization['id']}/teams"
    ).status_code == 404
    assert client.get(f"/api/v1/teams/{other_team.json()['id']}/members").status_code == 404
