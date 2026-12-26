# Role-Aware Invitation Onboarding Design

## Goal

Let invited teammates create their own TaskFlow account directly from an organization invitation, then present a workspace experience appropriate to their role in the active organization. Keep tenant boundaries explicit and enforce all permissions in the API.

## Scope

This change covers organization invitation acceptance, invitation-aware account registration, role-scoped workspace navigation and landing behavior, and focused regression tests. It does not add temporary passwords, forced password resets, a global user role, a new permission model, or a broad redesign of project and task pages.

## Invitation and account flow

An invitation remains bound to one organization, one normalized email address, one non-owner organization role, and one hashed one-time token with an expiry. The invite form does not set or distribute a password. Invitation tokens remain out of storage in plaintext and are included in email only as the existing private invitation link.

The invitation page validates the token and displays the organization name, invited email, and assigned role before asking the invitee to continue. A new invitee follows the link to a dedicated registration flow with the invitation context preserved. They choose their own password under the existing registration policy. The server validates the pending, unexpired invitation and exact normalized email match, then creates the user, membership with the invitation's role, and accepted invitation in one database transaction. A failure must leave no partial user, membership, or invitation state.

For an email that already has an account, the invitation page requires that user to sign in before accepting. Acceptance checks the signed-in user's email against the invitation, creates only the membership for that invitation's organization and role, and consumes the token atomically. A user already in that organization receives an explicit conflict rather than a duplicate membership.

Revoked, rejected, accepted, expired, unknown, and email-mismatched invitations cannot create accounts or memberships. Invitation links preserve their token through login and registration; failed sign-in or validation leaves the invitee able to retry without losing context. Ordinary public registration remains independent and does not grant organization access.

## Tenant roles and workspace experience

Roles remain properties of `OrganizationMembership`, not of `User`. A user's effective role is resolved from the selected organization membership. It must be recalculated on authentication, organization selection, and organization switching; client-side saved organization IDs are preferences only and never authorization evidence.

The workspace shell uses the active membership role to present appropriate navigation and affordances:

| Role | Default experience and visible management |
| --- | --- |
| Owner | Organization overview; people, invitation, role, team, project, and task management. |
| Admin | Organization overview; people, invitation, team, project, and task management, subject to existing owner-only restrictions. |
| Project Manager | Project and task workspaces, accessible teams, and project collaboration; no organization-wide people or role administration. |
| Member | Assigned work and accessible projects; permitted task updates and comments; no project or organization administration. |
| Viewer | Read-only accessible project, task, dashboard, and history views; no mutation controls. |

Routes and data remain shared where practical. The active role affects the landing route and available navigation/actions, not the identity or authorization of the underlying records. When no organization is selected, the user sees a neutral workspace-selection or create-workspace empty state rather than owner-oriented controls. Switching organizations clears stale selections and reloads the active membership role before role-specific navigation or actions are rendered.

Frontend visibility is usability, not security. Existing and new protected APIs continue to derive the acting user's organization membership from the authenticated session, verify project access, and reject unauthorized mutations. No frontend-supplied role is trusted. Viewer and cross-organization authorization are covered by backend tests.

## API and data behavior

Add a public invitation lookup endpoint that returns only safe invitation details for a valid pending token: organization identity/display name, invited email, role, and expiry. It must not expose token hashes, invitation management data, or unrelated organization/member records.

Add an invitation-aware registration operation, or an equivalent narrowly scoped endpoint, that accepts the invitation token and account credentials. It uses the existing password hashing and session-cookie mechanisms, normalizes email consistently, applies authentication rate limiting, and commits user creation, membership creation, invitation acceptance, and session creation transactionally. The response must not reveal account existence through unrelated invitation lookup behavior. Existing-user acceptance continues through authenticated invitation acceptance with CSRF protection and exact email matching.

The `GET /users/me` response remains the source of organization memberships and roles. Role-aware UI state is derived from that response and refreshed when the active organization changes. Database uniqueness constraints and invitation status checks remain authoritative against concurrent acceptance.

## Error handling

Return clear, non-sensitive results for invalid, expired, revoked, already-used, email-mismatched, and already-member invitations. Do not silently drop an invitation token while transitioning between sign-in, registration, and acceptance. Database uniqueness or concurrency conflicts roll back the full transaction and return a stable conflict response. The UI retains form input where safe and offers a retry or explicit sign-in path.

## Testing

Backend tests cover:

- New account registration from a valid invitation, with membership assigned only to the invited organization and with the exact invited role.
- Existing account sign-in followed by successful acceptance.
- Wrong-email, invalid, expired, revoked, rejected, and already-used invitation denial.
- Duplicate membership prevention and transaction rollback on conflict.
- Separate roles for one user in multiple organizations; organization switching never changes stored roles or leaks tenant data.
- Viewer and lower-privilege API denials for protected mutations, alongside permitted reads and role-appropriate operations.

Frontend validation covers token preservation across invite, register, and login routes; role-appropriate navigation and landing behavior; no management controls for roles that cannot use them; active-organization switching; and loading, empty, and invalid-invitation states. Use the repository's existing test/lint/build tooling without adding a new testing stack.

## Rollout and compatibility

Existing invitation links remain usable until their existing expiry and retain the current acceptance endpoint for signed-in users. Public registration and login continue to work. No schema change is expected unless implementation reveals that the existing invitation/session records cannot represent the required atomic flow; any such schema change must use an Alembic migration. Update README workflow documentation with the invite-link signup and role behavior.

## Acceptance criteria

1. A new invitee can open a valid invitation, create an account with a self-chosen password, and land in the invited organization with only the role granted by that invitation.
2. An existing user can sign in from the invitation flow and accept only when their account email matches the invited email.
3. Invalid, expired, revoked, rejected, accepted, or mismatched invitations never create a membership or expose another tenant's data.
4. One user's roles remain independent across organizations, and the interface refreshes role-specific navigation when the active organization changes.
5. Owner/Admin, Project Manager, Member, and Viewer interfaces expose only appropriate affordances, while API authorization remains authoritative.
6. Existing auth, invitation, project/task, and tenant-isolation tests continue to pass.
