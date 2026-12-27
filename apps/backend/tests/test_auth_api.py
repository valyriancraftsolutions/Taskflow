from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.api import invitations as invitation_api


def register_and_login(client: TestClient, email: str) -> None:
    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "display_name": "TaskFlow User",
            "password": "correct-horse-battery",
        },
    )
    assert registration.status_code == 201

    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "correct-horse-battery"},
    )
    assert login.status_code == 200


def create_invitation(
    client: TestClient,
    email: str,
    role: str = "member",
) -> tuple[dict[str, str], dict[str, str]]:
    register_and_login(client, "inviter@example.com")
    csrf = client.cookies["taskflow_csrf"]
    organization = client.post(
        "/api/v1/organizations",
        json={"name": "Invitation Workspace"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    invitation = client.post(
        f"/api/v1/organizations/{organization['id']}/invitations",
        json={"email": email, "role": role},
        headers={"X-CSRF-Token": csrf},
    )
    assert invitation.status_code == 201
    return organization, invitation.json()


def test_registration_login_and_session_logout(client: TestClient) -> None:
    register_and_login(client, "member@example.com")

    session_cookie = client.cookies.get("taskflow_session")
    csrf_cookie = client.cookies.get("taskflow_csrf")
    assert session_cookie
    assert csrf_cookie
    assert client.cookies.get("taskflow_session")

    profile = client.get("/api/v1/users/me")
    assert profile.status_code == 200
    assert profile.json()["email"] == "member@example.com"

    logout = client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": csrf_cookie},
    )
    assert logout.status_code == 204
    assert client.get("/api/v1/users/me").status_code == 401


def test_profile_updates_normalize_names_and_reject_whitespace_only(
    client: TestClient,
) -> None:
    register_and_login(client, "profile@example.com")
    csrf = client.cookies["taskflow_csrf"]

    updated = client.patch(
        "/api/v1/users/me",
        json={"display_name": "  New Name  "},
        headers={"X-CSRF-Token": csrf},
    )
    assert updated.status_code == 200
    assert updated.json()["display_name"] == "New Name"

    invalid = client.patch(
        "/api/v1/users/me",
        json={"display_name": "   "},
        headers={"X-CSRF-Token": csrf},
    )
    assert invalid.status_code == 422


def test_organization_mutation_requires_csrf_and_is_tenant_scoped(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")

    blocked = client.post("/api/v1/organizations", json={"name": "Northstar"})
    assert blocked.status_code == 403

    csrf_cookie = client.cookies["taskflow_csrf"]
    created = client.post(
        "/api/v1/organizations",
        json={"name": "Northstar"},
        headers={"X-CSRF-Token": csrf_cookie},
    )
    assert created.status_code == 201
    organization_id = created.json()["id"]

    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": csrf_cookie},
    )
    register_and_login(client, "outsider@example.com")

    hidden = client.get(f"/api/v1/organizations/{organization_id}")
    assert hidden.status_code == 404


def test_login_rejects_invalid_password_without_disclosing_account_state(
    client: TestClient,
) -> None:
    register_and_login(client, "member@example.com")

    response = client.post(
        "/api/v1/auth/login",
        json={"email": "member@example.com", "password": "wrong-password"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


def test_invitation_requires_matching_account_and_grants_the_invited_role(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    owner_csrf = client.cookies["taskflow_csrf"]
    organization = client.post(
        "/api/v1/organizations",
        json={"name": "Northstar"},
        headers={"X-CSRF-Token": owner_csrf},
    ).json()

    invited = client.post(
        f"/api/v1/organizations/{organization['id']}/invitations",
        json={"email": "teammate@example.com", "role": "member"},
        headers={"X-CSRF-Token": owner_csrf},
    )
    assert invited.status_code == 201
    invitation_token = invited.json()["invitation_token"]

    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": owner_csrf})
    register_and_login(client, "teammate@example.com")
    member_csrf = client.cookies["taskflow_csrf"]

    accepted = client.post(
        f"/api/v1/invitations/{invitation_token}/accept",
        headers={"X-CSRF-Token": member_csrf},
    )
    assert accepted.status_code == 200
    assert accepted.json()["role"] == "member"

    organization_view = client.get(f"/api/v1/organizations/{organization['id']}")
    assert organization_view.status_code == 200
    assert organization_view.json()["role"] == "member"

    forbidden_invite = client.post(
        f"/api/v1/organizations/{organization['id']}/invitations",
        json={"email": "another@example.com", "role": "viewer"},
        headers={"X-CSRF-Token": member_csrf},
    )
    assert forbidden_invite.status_code == 403


def test_password_reset_is_single_use_and_revokes_existing_sessions(
    client: TestClient,
) -> None:
    register_and_login(client, "member@example.com")

    known = client.post(
        "/api/v1/auth/password/forgot",
        json={"email": "member@example.com"},
    )
    unknown = client.post(
        "/api/v1/auth/password/forgot",
        json={"email": "missing@example.com"},
    )
    assert known.status_code == 200
    assert known.json()["message"] == unknown.json()["message"]
    reset_token = known.json()["development_reset_token"]
    assert reset_token

    reset = client.post(
        "/api/v1/auth/password/reset",
        json={"token": reset_token, "new_password": "new-correct-password"},
    )
    assert reset.status_code == 204
    assert client.get("/api/v1/users/me").status_code == 401

    reused = client.post(
        "/api/v1/auth/password/reset",
        json={"token": reset_token, "new_password": "another-correct-password"},
    )
    assert reused.status_code == 404

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "member@example.com", "password": "new-correct-password"},
    )
    assert login.status_code == 200


def test_owner_role_cannot_be_changed_or_removed_without_transfer(
    client: TestClient,
) -> None:
    register_and_login(client, "owner@example.com")
    csrf = client.cookies["taskflow_csrf"]
    organization = client.post(
        "/api/v1/organizations",
        json={"name": "Northstar"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    owner_id = client.get("/api/v1/users/me").json()["id"]

    changed = client.patch(
        f"/api/v1/organizations/{organization['id']}/members/{owner_id}",
        json={"role": "viewer"},
        headers={"X-CSRF-Token": csrf},
    )
    removed = client.delete(
        f"/api/v1/organizations/{organization['id']}/members/{owner_id}",
        headers={"X-CSRF-Token": csrf},
    )

    assert changed.status_code == 403
    assert removed.status_code == 403
    assert client.get(f"/api/v1/organizations/{organization['id']}").status_code == 200


def test_owner_can_list_and_revoke_pending_invitations(client: TestClient) -> None:
    register_and_login(client, "invited@example.com")
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    register_and_login(client, "owner@example.com")
    csrf = client.cookies["taskflow_csrf"]
    organization = client.post(
        "/api/v1/organizations",
        json={"name": "Northstar"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    invitation = client.post(
        f"/api/v1/organizations/{organization['id']}/invitations",
        json={"email": "invited@example.com", "role": "member"},
        headers={"X-CSRF-Token": csrf},
    ).json()

    pending = client.get(
        f"/api/v1/organizations/{organization['id']}/invitations"
    )
    assert pending.status_code == 200
    assert pending.json()[0]["status"] == "pending"

    revoked = client.delete(
        f"/api/v1/organizations/{organization['id']}/invitations/{invitation['id']}",
        headers={"X-CSRF-Token": csrf},
    )
    assert revoked.status_code == 204
    assert client.get(
        f"/api/v1/organizations/{organization['id']}/invitations"
    ).json()[0]["status"] == "revoked"

    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "invited@example.com", "password": "correct-horse-battery"},
    )
    assert login.status_code == 200
    invited_csrf = client.cookies["taskflow_csrf"]
    acceptance = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/accept",
        headers={"X-CSRF-Token": invited_csrf},
    )
    assert acceptance.status_code == 404


def test_invitation_preview_exposes_only_safe_pending_invitation_details(
    client: TestClient,
) -> None:
    organization, invitation = create_invitation(
        client, "new-member@example.com", "viewer"
    )

    preview = client.get(
        f"/api/v1/invitations/{invitation['invitation_token']}"
    )

    assert preview.status_code == 200
    assert preview.json()["organization_id"] == organization["id"]
    assert preview.json()["organization_name"] == "Invitation Workspace"
    assert preview.json()["email"] == "new-member@example.com"
    assert preview.json()["role"] == "viewer"
    assert "token_hash" not in preview.json()
    assert "invitation_token" not in preview.json()


def test_invitation_registration_creates_only_invited_membership_and_session(
    client: TestClient,
) -> None:
    organization, invitation = create_invitation(
        client, "new-member@example.com", "viewer"
    )

    registration = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Invited Viewer",
            "password": "a-long-self-chosen-password",
        },
    )

    assert registration.status_code == 201
    assert client.cookies.get("taskflow_session")
    profile = client.get("/api/v1/users/me")
    assert profile.status_code == 200
    assert profile.json()["email"] == "new-member@example.com"
    assert profile.json()["organizations"] == [
        {
            "id": organization["id"],
            "name": "Invitation Workspace",
            "slug": "invitation-workspace",
            "role": "viewer",
        }
    ]
    assert client.get(f"/api/v1/organizations/{organization['id']}/invitations").status_code == 403
    assert client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Second Account",
            "password": "another-self-chosen-password",
        },
    ).status_code == 404


def test_invitation_registration_rejects_an_existing_account(
    client: TestClient,
) -> None:
    organization, invitation = create_invitation(
        client, "existing-member@example.com"
    )
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": "existing-member@example.com",
            "display_name": "Existing Member",
            "password": "a-long-self-chosen-password",
        },
    )
    assert registration.status_code == 201

    invited_registration = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Existing Member",
            "password": "a-different-self-chosen-password",
        },
    )

    assert invited_registration.status_code == 409
    assert client.get("/api/v1/users/me").status_code == 401
    login = client.post(
        "/api/v1/auth/login",
        json={
            "email": "existing-member@example.com",
            "password": "a-long-self-chosen-password",
        },
    )
    assert login.status_code == 200
    assert client.get("/api/v1/users/me").json()["organizations"] == []
    assert client.get(f"/api/v1/organizations/{organization['id']}").status_code == 404


def test_revoked_invitation_cannot_register_an_account(
    client: TestClient,
) -> None:
    organization, invitation = create_invitation(
        client, "revoked-member@example.com"
    )
    csrf = client.cookies["taskflow_csrf"]
    revoked = client.delete(
        f"/api/v1/organizations/{organization['id']}/invitations/{invitation['id']}",
        headers={"X-CSRF-Token": csrf},
    )
    assert revoked.status_code == 204
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})

    registration = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Revoked Invitee",
            "password": "a-long-self-chosen-password",
        },
    )

    assert registration.status_code == 404
    assert client.post(
        "/api/v1/auth/login",
        json={
            "email": "revoked-member@example.com",
            "password": "a-long-self-chosen-password",
        },
    ).status_code == 401


def test_expired_invitation_cannot_preview_or_register(
    client: TestClient,
    monkeypatch,
) -> None:
    _, invitation = create_invitation(client, "expired-member@example.com")
    future = datetime.now(timezone.utc) + timedelta(days=8)
    monkeypatch.setattr(invitation_api, "utc_now", lambda: future)
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )

    preview = client.get(
        f"/api/v1/invitations/{invitation['invitation_token']}"
    )
    registration = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Expired Invitee",
            "password": "a-long-self-chosen-password",
        },
    )

    assert preview.status_code == 410
    assert registration.status_code == 404
    assert client.post(
        "/api/v1/auth/login",
        json={
            "email": "expired-member@example.com",
            "password": "a-long-self-chosen-password",
        },
    ).status_code == 401


def test_invitation_acceptance_rejects_a_different_signed_in_email(
    client: TestClient,
) -> None:
    organization, invitation = create_invitation(
        client, "invited-member@example.com"
    )
    csrf = client.cookies["taskflow_csrf"]
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    register_and_login(client, "different-account@example.com")

    accepted = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/accept",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )

    assert accepted.status_code == 404
    assert client.get("/api/v1/users/me").json()["organizations"] == []
    assert client.get(f"/api/v1/organizations/{organization['id']}").status_code == 404


def test_invited_user_keeps_distinct_roles_in_multiple_organizations(
    client: TestClient,
) -> None:
    register_and_login(client, "multi-org-owner@example.com")
    csrf = client.cookies["taskflow_csrf"]
    first_organization = client.post(
        "/api/v1/organizations",
        json={"name": "First Workspace"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    first_invitation = client.post(
        f"/api/v1/organizations/{first_organization['id']}/invitations",
        json={"email": "multi-org-user@example.com", "role": "member"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    first_registration = client.post(
        f"/api/v1/invitations/{first_invitation['invitation_token']}/register",
        json={
            "display_name": "Multi Org User",
            "password": "a-long-self-chosen-password",
        },
    )
    assert first_registration.status_code == 201
    client.post(
        "/api/v1/auth/logout",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )
    owner_login = client.post(
        "/api/v1/auth/login",
        json={
            "email": "multi-org-owner@example.com",
            "password": "correct-horse-battery",
        },
    )
    assert owner_login.status_code == 200
    csrf = client.cookies["taskflow_csrf"]
    second_organization = client.post(
        "/api/v1/organizations",
        json={"name": "Second Workspace"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    second_invitation = client.post(
        f"/api/v1/organizations/{second_organization['id']}/invitations",
        json={"email": "multi-org-user@example.com", "role": "viewer"},
        headers={"X-CSRF-Token": csrf},
    ).json()
    client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})
    member_login = client.post(
        "/api/v1/auth/login",
        json={
            "email": "multi-org-user@example.com",
            "password": "a-long-self-chosen-password",
        },
    )
    assert member_login.status_code == 200

    accepted = client.post(
        f"/api/v1/invitations/{second_invitation['invitation_token']}/accept",
        headers={"X-CSRF-Token": client.cookies["taskflow_csrf"]},
    )

    assert accepted.status_code == 200
    memberships = {
        organization["id"]: organization["role"]
        for organization in client.get("/api/v1/users/me").json()["organizations"]
    }
    assert memberships == {
        first_organization["id"]: "member",
        second_organization["id"]: "viewer",
    }
