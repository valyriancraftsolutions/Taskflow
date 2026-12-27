# Role-Aware Invitation Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let invitees create accounts from organization invitation links with self-chosen passwords and make the active organization role drive the signed-in workspace experience.

**Architecture:** Keep invitations and roles organization-scoped. Add a public, token-validated invitation preview and an atomic invite-registration endpoint that creates the user, membership, accepted invitation, and session together; preserve the existing sign-in-and-accept path for existing accounts. Derive role-specific navigation and post-auth landing destinations from `/users/me` plus the selected organization membership; backend authorization remains authoritative.

**Tech Stack:** FastAPI, Pydantic, SQLAlchemy 2, pytest/TestClient, Next.js App Router, React, TypeScript, existing CSS, ESLint.

---

## File map

- Modify `apps/backend/app/api/invitations.py` — safe invitation preview, invite-based registration, and atomic existing-user acceptance.
- Modify `apps/backend/app/schemas/organizations.py` — invite-registration request validation.
- Modify `apps/backend/app/core/rate_limit.py` — cover invite-based registration with authentication throttling.
- Modify `apps/backend/tests/test_auth_api.py` — invite registration, token lifecycle, role scoping, and acceptance regression tests.
- Modify `apps/frontend/src/app/invitations/page.tsx` — preview invitation, route new users to invite registration, accept for signed-in invitees, and select the joined organization.
- Modify `apps/frontend/src/app/(auth)/_components/auth-form.tsx` — preserve invitation return context on login and route authenticated users to the selected role's home.
- Modify `apps/frontend/src/app/(auth)/register/page.tsx` — pass invitation context to the registration form when present.
- Create `apps/frontend/src/app/(auth)/_components/invitation-registration-form.tsx` — self-service invited account form calling the invite-registration endpoint.
- Create `apps/frontend/src/app/(auth)/invitation-register/page.tsx` — dedicated invite-registration route.
- Modify `apps/frontend/src/app/_components/workspace-shell.tsx` — resolve active organization role before displaying navigation; filter links and actions by that role and reset stale workspace selection on organization switch.
- Modify `apps/frontend/src/app/page.tsx` — provide a neutral no-organization state rather than suggesting every account is an organization manager.
- Modify `apps/frontend/src/app/team/page.tsx` — retain member/team viewing for authorized organization members while restricting organization people/invitation/role controls to Owner/Admin.
- Modify `README.md` — describe invitation-link account creation and role-specific navigation.

## Task 1: Invitation preview and secure atomic registration API

**Files:**
- Modify: `apps/backend/app/schemas/organizations.py`
- Modify: `apps/backend/app/api/invitations.py`
- Modify: `apps/backend/app/core/rate_limit.py`
- Test: `apps/backend/tests/test_auth_api.py`

- [x] **Step 1: Write failing API tests**

Add tests proving a valid invitation can create a new user with the invited email, accept the invitation, grant only the invited organization role, and establish a usable session. Also test the safe preview response and invalid/expired/revoked/already-used/mismatched-email, duplicate-account, and existing-membership cases. Assert rejected registration leaves no user or membership.

```python
def test_invitation_registration_creates_only_invited_membership(client):
    owner, organization, invitation = create_invitation(client, "new-member@example.com", "viewer")
    response = client.post(
        f"/api/v1/invitations/{invitation['invitation_token']}/register",
        json={
            "display_name": "Invited Viewer",
            "password": "a-long-self-chosen-password",
        },
    )
    assert response.status_code == 201
    profile = client.get("/api/v1/users/me")
    assert [(item["id"], item["role"]) for item in profile.json()["organizations"]] == [
        (organization["id"], "viewer")
    ]
    assert client.get(f"/api/v1/organizations/{organization['id']}").status_code == 200
    assert client.get(f"/api/v1/organizations/{organization['id']}/invitations").status_code == 403
```

- [x] **Step 2: Run the new tests and confirm the expected missing-route failure**

Run from `apps/backend`: `python -m pytest tests/test_auth_api.py -q`

Expected: the new invitation-registration and invitation-preview assertions fail because those routes do not exist yet; existing auth tests remain green.

- [x] **Step 3: Add validated request and rate limit**

Define an invitation-registration request containing `display_name` (2-100 chars) and `password` (12-128 chars), applying the existing trimming rules. Include `POST /api/v1/invitations/{token}/register` in auth rate limiting without exempting ordinary authentication endpoints.

```python
class InvitationRegistrationRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("display_name")
    @classmethod
    def normalize_display_name(cls, value: str) -> str:
        return value.strip()
```

- [x] **Step 4: Implement token preview and transactional invite registration**

Add `GET /api/v1/invitations/{token}` returning only organization ID/name, invited email, role, and expiry for a valid pending invitation. Add `POST /api/v1/invitations/{token}/register`: validate the token and expiry before writes, reject existing accounts with a sign-in-directed 409, create user/membership/session, set the standard session and CSRF cookies, and mark the invitation accepted in the same commit. Hash the password and session/CSRF tokens with existing helpers. Catch `IntegrityError`, roll back all writes, and return a stable 409. Never return token hashes.

```python
@router.get("/{token}")
def preview_invitation(token: str, db: Session = Depends(get_db)):
    invitation = get_pending_invitation(hash_token(token), db)
    return {
        "organization_id": str(invitation.organization_id),
        "organization_name": invitation.organization.name,
        "email": invitation.email,
        "role": invitation.role,
        "expires_at": invitation.expires_at,
    }
```

- [x] **Step 5: Make existing-user acceptance atomic and reject role escalation**

Keep the existing CSRF-protected acceptance endpoint. Use a single transaction for membership creation and invitation consumption. Convert duplicate-membership integrity conflicts to 409 with rollback. Keep the exact normalized-email check and ensure only the invitation's organization and stored role are applied.

- [x] **Step 6: Run backend auth tests**

Run from `apps/backend`: `python -m pytest tests/test_auth_api.py -q`

Expected: all auth and invite lifecycle tests pass, including the newly added regression cases.

## Task 2: Invitation-aware signup and acceptance UI

**Files:**
- Modify: `apps/frontend/src/app/invitations/page.tsx`
- Modify: `apps/frontend/src/app/(auth)/_components/auth-form.tsx`
- Modify: `apps/frontend/src/app/(auth)/register/page.tsx`
- Create: `apps/frontend/src/app/(auth)/_components/invitation-registration-form.tsx`
- Create: `apps/frontend/src/app/(auth)/invitation-register/page.tsx`

- [x] **Step 1: Specify invitation UI behavior with testable component boundaries**

Use the existing page-level API conventions and form components. The invitation page fetches preview data, distinguishes signed-out and signed-in users, routes to `/invitation-register?token=...` or `/login?returnTo=...`, and for acceptance stores the returned organization ID before navigating to `/`. The new form posts only the invitation token, display name, and self-chosen password; it never falls back to ordinary account registration.

- [x] **Step 2: Preserve invite context on the existing login route**

Read and validate `returnTo` as a local relative path before use. After login, send invitees back to their invitation page rather than dropping the token; for regular login, load `/users/me`, select the saved organization if it belongs to the account or the first membership, save that organization ID, and route by its role.

```ts
function homeForRole(role: string): string {
  if (role === "project_manager") return "/projects";
  if (role === "member") return "/tasks";
  if (role === "viewer") return "/projects";
  return "/";
}
```

- [x] **Step 3: Build the dedicated invite registration page and form**

Validate required token presence, collect display name/password with the same existing password bounds, submit to the invitation registration endpoint, and on success save the response organization's ID before navigating to the new member's role-appropriate home. Render loading, invalid/expired, duplicate-account-with-sign-in-link, validation, and retry states accessibly.

- [x] **Step 4: Wire existing registration to retain invitations**

If public `/register` receives an invitation token, forward the user to the dedicated invitation registration flow instead of accidentally creating an unassociated account. Without a token, preserve existing independent registration behavior.

- [x] **Step 5: Verify frontend quality**

Run from `apps/frontend`: `npm run lint` and `npm run build`.

Expected: no lint/type errors; regular registration/login links continue to work and invite tokens remain in all auth transitions.

## Task 3: Role-aware workspace navigation and landing

**Files:**
- Modify: `apps/frontend/src/app/_components/workspace-shell.tsx`
- Modify: `apps/frontend/src/app/page.tsx`
- Modify: `apps/frontend/src/app/team/page.tsx`

- [x] **Step 1: Define role-specific navigation from the active organization membership**

Use the `role` field already returned by `/users/me` for the selected membership. Show Owner/Admin organization-management entry points; show Project Manager project/task workflows without organization-wide people administration; show Member assigned tasks and accessible projects; show Viewer read-only projects/tasks/dashboard. Never accept a role from a URL, form, or localStorage.

- [x] **Step 2: Refresh organization context without stale permissions**

When switching organizations, clear team/project selections and role-dependent UI first, then load the new organization's membership/teams. Ensure failed loads clear prior data rather than leaving the previous role's management links visible. The organization ID in localStorage is only a selection hint and must match an organization in `/users/me`.

- [x] **Step 3: Implement role-aware home and empty states**

Route post-login and post-invitation acceptance according to the selected membership role. If a user has no organizations, show a neutral workspace-selection/create-workspace state. Keep no-organization accounts from seeing organization management as if they were owners.

- [x] **Step 4: Restrict management affordances consistently**

Preserve team/member visibility for authorized organization members where already supported, but render invitations, organization role changes, member removal, team CRUD, and project creation only to roles permitted by existing backend behavior. Ensure Viewer sees no mutation controls for tasks, comments, projects, or team administration; do not alter API permissions to match a frontend shortcut.

- [x] **Step 5: Re-run frontend lint/build**

Run from `apps/frontend`: `npm run lint` and `npm run build`.

Expected: lint and production build succeed; role changes on organization switch update visible navigation.

## Task 4: Cross-organization and role regression coverage

**Files:**
- Modify: `apps/backend/tests/test_auth_api.py`
- Modify: `apps/backend/tests/test_project_task_api.py`
- Modify: `README.md`

- [x] **Step 1: Add multi-organization role tests**

Create one user with different membership roles in two organizations. Assert `/users/me` reports each role only alongside its corresponding organization; verify invitation acceptance adds only the invited organization membership and does not change existing roles.

- [x] **Step 2: Cover Viewer and lower-role backend authorization**

Exercise read access to authorized projects/tasks and denied mutations for Viewer; exercise organization-management denials for Project Manager and Member. Also verify non-members cannot access the invited organization's projects or people endpoints.

- [x] **Step 3: Run the focused backend suites**

Run from `apps/backend`: `python -m pytest tests/test_auth_api.py tests/test_project_task_api.py tests/test_teams_api.py -q`

Expected: all selected tests pass, with cross-organization and role denials represented in assertions.

- [x] **Step 4: Document the invite and role workflow**

Update README with invite-link account creation using a self-chosen password, existing-account acceptance, the organization-scoped role model, and the role-based landing/navigation behavior. State that the backend remains the permission authority.

## Task 5: End-to-end verification and handoff

**Files:**
- Verify changed frontend/backend files and README.

- [x] **Step 1: Run the full backend suite**

Run from `apps/backend`: `python -m pytest -q`

Expected: full backend suite passes, including auth, invitation, team, tenant isolation, collaboration, and task/project coverage.

- [x] **Step 2: Run frontend lint and production build**

Run from `apps/frontend`: `npm run lint` followed by `npm run build`.

Expected: both commands exit successfully.

- [x] **Step 3: Smoke-test invitation flow on the isolated local preview**

Using an isolated development database, create an owner and organization, issue an invitation, preview it unauthenticated, register a new invitee through the invitation link, verify their session and organization/role, and confirm role-specific navigation. Also sign in as an existing invited account, accept the invitation, and verify wrong-email, revoked, and expired links do not grant membership. Do not migrate or overwrite a pre-existing preview database without identifying it.

- [x] **Step 4: Update progress and hand off**

Update README and the session plan with completed workflows and known limits. Report exact preview URL/credentials only if created for this smoke test; otherwise state that live smoke testing is blocked by unavailable infrastructure. Leave unrelated working-tree files unchanged.
