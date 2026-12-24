import { ApiError, bad, created, endpoint, needAdmin, needId } from "../../../../lib/api.js";
import { audit, cancelInvitation, changeMember, createInvitation, memberRole } from "../../../../lib/store.js";

/*
  POST   /api/v1/team { "role": "member" }            a link for one person, good for 7 days
  PATCH  /api/v1/team { "user_id", "role" }           changes someone's role
  DELETE /api/v1/team?user_id=... or ?invitation=...  removes a person (or yourself), or a link
*/

const outcome = (r) => {
  if (r === "last_owner") throw bad("A workspace needs an owner. Make someone else an owner first.", "last_owner");
  if (r === "not_found") throw new ApiError(404, "not_found", "That person is not in this workspace.");
  return { ok: true };
};
// Admins manage members. Only an owner can touch an owner or make one.
async function allow(who, target, role) {
  needAdmin(who);
  if (who.role !== "owner" && (role === "owner" || (await memberRole(who.orgId, target)) === "owner")) {
    throw new ApiError(403, "forbidden", "Only an owner can do this.");
  }
}

export default endpoint("/api/v1/team", {
  POST: async (req, _res, who) => {
    needAdmin(who);
    const role = req.body?.role;
    if (!["admin", "member"].includes(role)) throw bad("\"role\" must be admin or member.");
    const invitation = await createInvitation(who.orgId, who.userId, role);
    await audit(who.orgId, who.userId, "team.invited", role);
    return created(invitation);
  },
  PATCH: async (req, _res, who) => {
    const { user_id, role } = req.body || {};
    needId(user_id, "Person");
    if (!["owner", "admin", "member"].includes(role)) throw bad("\"role\" must be owner, admin or member.");
    await allow(who, user_id, role);
    const done = outcome(await changeMember(who.orgId, user_id, role));
    await audit(who.orgId, who.userId, "team.role_changed", `${user_id}: ${role}`);
    return done;
  },
  DELETE: async (req, _res, who) => {
    if (req.query.invitation) {
      needAdmin(who);
      await cancelInvitation(who.orgId, needId(req.query.invitation, "Invitation"));
      await audit(who.orgId, who.userId, "team.invitation_cancelled");
      return { ok: true };
    }
    const target = needId(req.query.user_id, "Person");
    if (target !== who.userId) await allow(who, target, null);
    const done = outcome(await changeMember(who.orgId, target, null));
    await audit(who.orgId, who.userId, target === who.userId ? "team.left" : "team.removed", target);
    return done;
  }
}, { keys: false });
