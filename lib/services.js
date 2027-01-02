import { ApiError } from "./api.js";
import { freeProviders } from "./providers.js";
import { countryOf, leaveOut } from "./region.js";
import { ready } from "./router.js";

// The AI services this check may use. A company's documents reach a free service only when the
// company allowed that, because free plans may learn from what they are sent.
export function servicesFor(req, who, settings, input, documents) {
  const region = leaveOut(who.keyId ? null : countryOf(req));
  const closed = [...region, ...settings.providers_off];
  const free = settings.free_ai === "never" || (settings.free_ai === "no_documents" && documents.length > 0 && !input.allowFree) ? freeProviders() : [];
  if (ready(region) && !ready(closed)) throw new ApiError(503, "no_provider", "Every AI service that is connected is switched off for this workspace. Switch one on under AI services.");
  if (ready(closed) && !ready([...closed, ...free])) {
    throw new ApiError(403, "free_ai_not_allowed", settings.free_ai === "never"
      ? "Only free AI services are connected, and this workspace does not allow them."
      : "Only free AI services are connected, and they may learn from what they are sent. An admin can allow them for documents under AI services, or send \"allow_free_ai\": true.");
  }
  return [...closed, ...free];
}
