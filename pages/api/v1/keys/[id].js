import { endpoint } from "../../../../lib/api.js";
import { remove } from "./index.js";

/* DELETE /api/v1/keys/{id}   switches a key off */
export default endpoint("/api/v1/keys/{id}", { DELETE: remove }, { keys: false });
