"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { WorkspaceShell } from "../_components/workspace-shell";
import { apiRequest, selectedOrganizationId } from "../../lib/api";

type Organization = { id: string; name: string; role: string };
type Member = { id: string; email: string; display_name: string; role: string };
type Invitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  expires_at: string;
};
type CreatedInvitation = Invitation & { invitation_token: string | null };
type Account = { id: string; organizations: Organization[] };
type Team = { id: string; name: string; member_count: number; created_at: string };
type TeamMember = {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: string;
  created_at: string;
};

const roles = [
  { value: "admin", label: "Admin" },
  { value: "project_manager", label: "Project manager" },
  { value: "member", label: "Member" },
  { value: "viewer", label: "Viewer" },
];

export default function TeamPage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const organizationsRef = useRef<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [actorRole, setActorRole] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [teamName, setTeamName] = useState("");
  const [renamedTeam, setRenamedTeam] = useState("");
  const [memberToAdd, setMemberToAdd] = useState("");
  const [teamFormOpen, setTeamFormOpen] = useState(false);
  const [teamEditOpen, setTeamEditOpen] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [inviteLink, setInviteLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTeam = useCallback(async (
    orgId: string,
    role: string,
    preferredTeamId = "",
  ) => {
    if (!orgId) {
      setMembers([]);
      setInvitations([]);
      setTeams([]);
      setTeamMembers([]);
      setSelectedTeamId("");
      setLoading(false);
      return;
    }
    setOrganizationId(orgId);
    setActorRole(role);
    setLoading(true);
    try {
      const canManageOrganization = ["owner", "admin"].includes(role);
      const [memberList, invitationList, teamList] = await Promise.all([
        canManageOrganization
          ? apiRequest<Member[]>(`/organizations/${orgId}/members`)
          : Promise.resolve([]),
        canManageOrganization
          ? apiRequest<Invitation[]>(`/organizations/${orgId}/invitations`)
          : Promise.resolve([]),
        apiRequest<Team[]>(`/organizations/${orgId}/teams`),
      ]);
      const requestedTeam = preferredTeamId
        || new URLSearchParams(window.location.search).get("team")
        || "";
      const selectedTeam = teamList.find((item) => item.id === requestedTeam)
        ?? teamList[0];
      setMembers(memberList);
      setInvitations(invitationList);
      setTeams(teamList);
      setSelectedTeamId(selectedTeam?.id ?? "");
      setTeamMembers(
        selectedTeam
          ? await apiRequest<TeamMember[]>(`/teams/${selectedTeam.id}/members`)
          : [],
      );
      setRenamedTeam(selectedTeam?.name ?? "");
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Team information could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialize = async () => {
      try {
        const account = await apiRequest<Account>("/users/me");
        setCurrentUserId(account.id);
        organizationsRef.current = account.organizations;
        setOrganizations(account.organizations);
        const saved = selectedOrganizationId();
        const organization = account.organizations.find((item) => item.id === saved)
          ?? account.organizations[0];
        if (organization) {
          localStorage.setItem("taskflow:organization", organization.id);
          await loadTeam(
            organization.id,
            organization.role,
            new URLSearchParams(window.location.search).get("team") ?? "",
          );
          if (new URLSearchParams(window.location.search).get("create") === "1") {
            setTeamFormOpen(true);
          }
        } else {
          setLoading(false);
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Your team could not be loaded.");
        setLoading(false);
      }
    };
    void initialize();
    const switchOrganization = () => {
      const id = selectedOrganizationId();
      const organization = organizationsRef.current.find((item) => item.id === id);
      if (organization) void loadTeam(organization.id, organization.role);
    };
    const selectTeam = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string") return;
      setSelectedTeamId(event.detail);
      setTeamEditOpen(false);
      void apiRequest<TeamMember[]>(`/teams/${event.detail}/members`)
        .then(setTeamMembers)
        .catch((caught: unknown) => {
          setError(caught instanceof Error ? caught.message : "Team members could not be loaded.");
        });
    };
    const openTeamForm = () => setTeamFormOpen(true);
    window.addEventListener("taskflow:organization-changed", switchOrganization);
    window.addEventListener("taskflow:team-selected", selectTeam);
    window.addEventListener("taskflow:create-team", openTeamForm);
    return () => {
      window.removeEventListener("taskflow:organization-changed", switchOrganization);
      window.removeEventListener("taskflow:team-selected", selectTeam);
      window.removeEventListener("taskflow:create-team", openTeamForm);
    };
  }, [loadTeam]);

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId) return;
    setBusy(true);
    setError("");
    setNotice("");
    setInviteLink("");
    try {
      const invitation = await apiRequest<CreatedInvitation>(
        `/organizations/${organizationId}/invitations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, role: inviteRole }),
        },
      );
      setEmail("");
      if (invitation.invitation_token) {
        setInviteLink(`${window.location.origin}/invitations?token=${encodeURIComponent(invitation.invitation_token)}`);
        setNotice("Invitation created. Share this private link with the invited address.");
      } else {
        setNotice("Invitation email sent.");
      }
      await loadTeam(organizationId, actorRole);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invitation could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(member: Member, role: string) {
    setError("");
    try {
      await apiRequest(`/organizations/${organizationId}/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      setMembers((current) => current.map((item) => item.id === member.id ? { ...item, role } : item));
      setTeamMembers((current) =>
        current.map((item) => item.user_id === member.id ? { ...item, role } : item),
      );
      if (member.id === currentUserId) setActorRole(role);
      setNotice(`${member.display_name}'s role was updated.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Role could not be updated.");
    }
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`Remove ${member.display_name} from this organization?`)) return;
    setError("");
    try {
      await apiRequest<void>(`/organizations/${organizationId}/members/${member.id}`, {
        method: "DELETE",
      });
      setMembers((current) => current.filter((item) => item.id !== member.id));
      await loadTeam(organizationId, actorRole, selectedTeamId);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setNotice(`${member.display_name} was removed.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Member could not be removed.");
    }
  }

  async function revokeInvitation(invitation: Invitation) {
    if (!window.confirm(`Revoke the invitation for ${invitation.email}?`)) return;
    try {
      await apiRequest<void>(
        `/organizations/${organizationId}/invitations/${invitation.id}`,
        { method: "DELETE" },
      );
      await loadTeam(organizationId, actorRole);
      setNotice("Invitation revoked.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invitation could not be revoked.");
    }
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice("Invitation link copied.");
    } catch {
      setError("The link could not be copied. Select and copy it manually.");
    }
  }

  async function createOrganizationTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId) return;
    setTeamBusy(true);
    setError("");
    setNotice("");
    try {
      const team = await apiRequest<Team>(`/organizations/${organizationId}/teams`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: teamName.trim() }),
      });
      setTeamName("");
      setTeamFormOpen(false);
      await loadTeam(organizationId, actorRole, team.id);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setNotice(`${team.name} team created.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team could not be created.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function addTeamMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTeamId || !memberToAdd) return;
    setTeamBusy(true);
    setError("");
    try {
      await apiRequest(`/teams/${selectedTeamId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: memberToAdd }),
      });
      await loadTeam(organizationId, actorRole, selectedTeamId);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setMemberToAdd("");
      setNotice("Team member added.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team member could not be added.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function saveTeamName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTeamId) return;
    setTeamBusy(true);
    setError("");
    try {
      await apiRequest(`/teams/${selectedTeamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: renamedTeam.trim() }),
      });
      setTeamEditOpen(false);
      await loadTeam(organizationId, actorRole, selectedTeamId);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setNotice("Team name updated.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team could not be updated.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function deleteOrganizationTeam(team: Team) {
    if (!window.confirm(`Delete ${team.name}? This removes the team group, not its organization members.`)) {
      return;
    }
    setTeamBusy(true);
    setError("");
    try {
      await apiRequest<void>(`/teams/${team.id}`, { method: "DELETE" });
      await loadTeam(organizationId, actorRole);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setNotice(`${team.name} team deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team could not be deleted.");
    } finally {
      setTeamBusy(false);
    }
  }

  async function removeTeamMember(member: TeamMember) {
    if (!selectedTeamId) return;
    setError("");
    try {
      await apiRequest<void>(`/teams/${selectedTeamId}/members/${member.user_id}`, {
        method: "DELETE",
      });
      await loadTeam(organizationId, actorRole, selectedTeamId);
      window.dispatchEvent(new Event("taskflow:teams-updated"));
      setNotice(`${member.display_name} was removed from the team.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The team member could not be removed.");
    }
  }

  const canManage = ["owner", "admin"].includes(actorRole);
  const selectedTeam = teams.find((team) => team.id === selectedTeamId);
  const availableMembers = members.filter(
    (member) => !teamMembers.some((teamMember) => teamMember.user_id === member.id),
  );

  return (
    <WorkspaceShell active="Team">
      <main className="page-content" id="main-content">
        <div className="page-heading">
          <div>
            <span className="setup-kicker">{canManage ? "People and access" : "Team directory"}</span>
            <h1>{canManage ? "Teams &amp; members" : "Workspace teams"}</h1>
            <p>
              {canManage
                ? "Organize your people into focused teams and manage workspace access."
                : "Browse the teams and projects available in this workspace."}
            </p>
          </div>
          <span className="count-pill">{members.length} members</span>
        </div>

        {organizations.length > 0 && (
          <section className="data-panel organization-teams-panel" aria-labelledby="organization-teams-title">
            <div className="panel-heading">
              <div>
                <span className="setup-kicker">Workspace groups</span>
                <h2 id="organization-teams-title">Teams <span className="team-total">{teams.length}</span></h2>
              </div>
              {canManage && (
                <button
                  className="primary-action team-create-toggle"
                  onClick={() => setTeamFormOpen((open) => !open)}
                  type="button"
                >
                  <span aria-hidden="true">+</span> New team
                </button>
              )}
            </div>
            <p className="team-permission-note">
              Teams group people for easier navigation. Workspace roles continue to control permissions.
            </p>
            {teamFormOpen && canManage && (
              <form className="team-create-form" onSubmit={createOrganizationTeam}>
                <label className="sr-only" htmlFor="new-team-name">Team name</label>
                <input
                  autoFocus
                  id="new-team-name"
                  maxLength={60}
                  minLength={1}
                  onChange={(event) => setTeamName(event.target.value)}
                  placeholder="e.g. Engineering"
                  required
                  value={teamName}
                />
                <button className="primary-action" disabled={teamBusy} type="submit">
                  {teamBusy ? "Creating…" : "Create team"}
                </button>
                <button
                  className="quiet-button"
                  onClick={() => setTeamFormOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
              </form>
            )}
            {teams.length === 0 ? (
              <div className="team-empty-state">
                <span className="team-empty-icon" aria-hidden="true">#</span>
                <div>
                  <strong>No teams yet</strong>
                  <p>Create teams such as Engineering, Product, or Design to group workspace members.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="team-choice-list" aria-label="Teams in this workspace">
                  {teams.map((team) => (
                    <button
                      aria-pressed={team.id === selectedTeamId}
                      className={`team-choice${team.id === selectedTeamId ? " team-choice-active" : ""}`}
                      key={team.id}
                      onClick={() => {
                        setTeamEditOpen(false);
                        window.dispatchEvent(
                          new CustomEvent("taskflow:team-selected", { detail: team.id }),
                        );
                      }}
                      type="button"
                    >
                      <span className="team-choice-icon">#</span>
                      <span className="team-choice-copy">
                        <strong>{team.name}</strong>
                        <small>{team.member_count} {team.member_count === 1 ? "member" : "members"}</small>
                      </span>
                      {team.id === selectedTeamId && <span className="team-choice-current">Selected</span>}
                    </button>
                  ))}
                </div>
                {selectedTeam && (
                  <div className="team-detail">
                    <div className="team-detail-heading">
                      <div>
                        <span className="setup-kicker">Team members</span>
                        <h3>{selectedTeam.name}</h3>
                      </div>
                      {canManage && (
                        <div className="team-management-actions">
                          <button
                            className="quiet-button"
                            onClick={() => {
                              setRenamedTeam(selectedTeam.name);
                              setTeamEditOpen((open) => !open);
                            }}
                            type="button"
                          >
                            {teamEditOpen ? "Cancel edit" : "Rename"}
                          </button>
                          <button
                            className="quiet-button danger-text"
                            disabled={teamBusy}
                            onClick={() => void deleteOrganizationTeam(selectedTeam)}
                            type="button"
                          >
                            Delete team
                          </button>
                        </div>
                      )}
                    </div>
                    {teamEditOpen && canManage && (
                      <form className="team-rename-form" onSubmit={saveTeamName}>
                        <label className="sr-only" htmlFor="rename-team">New team name</label>
                        <input
                          id="rename-team"
                          maxLength={60}
                          minLength={1}
                          onChange={(event) => setRenamedTeam(event.target.value)}
                          required
                          value={renamedTeam}
                        />
                        <button className="primary-action" disabled={teamBusy} type="submit">
                          {teamBusy ? "Saving…" : "Save name"}
                        </button>
                      </form>
                    )}
                    {canManage && availableMembers.length > 0 && (
                      <form className="team-member-add-form" onSubmit={addTeamMember}>
                        <label className="sr-only" htmlFor="add-team-member">Add an organization member</label>
                        <select
                          id="add-team-member"
                          onChange={(event) => setMemberToAdd(event.target.value)}
                          required
                          value={memberToAdd}
                        >
                          <option value="">Add a workspace member…</option>
                          {availableMembers.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.display_name} · {member.role.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                        <button className="quiet-button" disabled={teamBusy || !memberToAdd} type="submit">
                          Add to team
                        </button>
                      </form>
                    )}
                    {teamMembers.length === 0 ? (
                      <p className="team-members-empty">No members have been added to this team yet.</p>
                    ) : (
                      <div className="team-member-list">
                        {teamMembers.map((member) => (
                          <div className="team-member-row" key={member.user_id}>
                            <span className="organization-avatar" aria-hidden="true">
                              {member.display_name.charAt(0).toUpperCase()}
                            </span>
                            <span className="team-member-name">
                              <strong>{member.display_name}</strong>
                              <small>{member.email}</small>
                            </span>
                            <span className="role-pill">{member.role.replace("_", " ")}</span>
                            {canManage && (
                              <button
                                className="text-link danger-text"
                                onClick={() => void removeTeamMember(member)}
                                type="button"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {canManage && (
          <form className="inline-create-form team-invite-form" onSubmit={inviteMember}>
            <div className="form-field">
              <label htmlFor="invite-email">Invite by email</label>
              <input
                autoComplete="email"
                id="invite-email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="teammate@company.com"
                required
                type="email"
                value={email}
              />
            </div>
            <div className="form-field">
              <label htmlFor="invite-role">Organization role</label>
              <select id="invite-role" onChange={(event) => setInviteRole(event.target.value)} value={inviteRole}>
                {roles
                  .filter((role) => actorRole === "owner" || role.value !== "admin")
                  .map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
              </select>
            </div>
            <button className="primary-action" disabled={busy} type="submit">
              {busy ? "Sending…" : "Send invitation"}
            </button>
          </form>
        )}

        {inviteLink && (
          <div className="invite-link-panel" role="status">
            <label htmlFor="invite-link">Development invite link</label>
            <div>
              <input id="invite-link" readOnly value={inviteLink} />
              <button className="quiet-button" onClick={() => void copyInviteLink()} type="button">Copy link</button>
            </div>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}

        {loading ? (
          <div className="loading-state" role="status">Loading your team…</div>
        ) : organizations.length === 0 ? (
          <div className="empty-state">
            <h2>Create or join an organization first</h2>
            <p>Your organization members and invitations will appear here.</p>
          </div>
        ) : canManage ? (
          <section className="data-panel team-panel" aria-labelledby="members-title">
            <div className="panel-heading">
              <div>
                <span className="setup-kicker">Organization access</span>
                <h2 id="members-title">Members</h2>
              </div>
            </div>
            <div className="team-table-wrap">
              <table className="team-table">
                <thead>
                  <tr><th>Member</th><th>Role</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const isProtected = member.role === "owner"
                      || (actorRole === "admin" && member.role === "admin");
                    return (
                      <tr key={member.id}>
                        <td>
                          <span className="team-member">
                            <span className="organization-avatar" aria-hidden="true">
                              {member.display_name.charAt(0).toUpperCase()}
                            </span>
                            <span><strong>{member.display_name}</strong><small>{member.email}</small></span>
                          </span>
                        </td>
                        <td>
                          {canManage && !isProtected ? (
                            <label>
                              <span className="sr-only">Role for {member.display_name}</span>
                              <select
                                className="table-select"
                                onChange={(event) => void changeRole(member, event.target.value)}
                                value={member.role}
                              >
                                {roles
                                  .filter((role) => actorRole === "owner" || role.value !== "admin")
                                  .map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                              </select>
                            </label>
                          ) : <span className="role-pill">{member.role.replace("_", " ")}</span>}
                        </td>
                        <td>
                          {canManage && !isProtected && (
                            <button className="text-link danger-text" onClick={() => void removeMember(member)} type="button">
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {canManage && invitations.length > 0 && (
          <section className="data-panel team-panel invitations-panel" aria-labelledby="invitations-title">
            <div className="panel-heading">
              <div>
                <span className="setup-kicker">Pending access</span>
                <h2 id="invitations-title">Invitations</h2>
              </div>
            </div>
            <div className="invitation-list">
              {invitations.map((invitation) => (
                <div className="invitation-row" key={invitation.id}>
                  <span><strong>{invitation.email}</strong><small>{invitation.role.replace("_", " ")}</small></span>
                  <span className={`status-pill status-${invitation.status}`}>{invitation.status}</span>
                  <time dateTime={invitation.expires_at}>Expires {new Date(invitation.expires_at).toLocaleDateString()}</time>
                  {invitation.status === "pending" && (
                    <button className="text-link danger-text" onClick={() => void revokeInvitation(invitation)} type="button">
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </WorkspaceShell>
  );
}
