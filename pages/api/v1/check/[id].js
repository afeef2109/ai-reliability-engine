import { ApiError, endpoint, needId } from "../../../../lib/api.js";
import { getCheck } from "../../../../lib/store.js";
import { toReply } from "../../../../lib/result.js";

/* GET /api/v1/check/{id}   a check from this workspace's history */

export default endpoint("/api/v1/check/{id}", {
  GET: async (req, _res, who) => {
    const row = await getCheck(who.orgId, needId(req.query.id, "Verification"));
    if (!row) throw new ApiError(404, "not_found", "There is no verification with that id.");
    return { ...toReply(row), question: row.prompt, created_at: row.created_at };
  }
});
