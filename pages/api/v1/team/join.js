import { bad, endpoint } from "../../../../lib/api.js";
import { acceptInvitation, audit } from "../../../../lib/store.js";

/* POST /api/v1/team/join { "token": "..." }   uses an invitation link */

export default endpoint("/api/v1/team/join", {
  POST: async (req, _res, who) => {
    const token = req.body?.token;
    const org = typeof token === "string" && token.length < 100 ? await acceptInvitation(token, who.userId) : null;
    if (!org) throw bad("This invitation was already used, has expired or was cancelled. Ask for a new one.", "invitation");
    await audit(org, who.userId, "team.joined");
    return { organization_id: org };
  }
}, { keys: false });
