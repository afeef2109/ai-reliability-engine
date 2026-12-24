/*
  Work that must not keep the customer waiting: notifications, webhooks and logs.

  On Vercel a server may stop as soon as it has replied, unless it is told what is still
  running. That is what "waitUntil" on the request context is for; on a normal server the
  work simply carries on.
*/
const running = new Set();

export function background(work) {
  const p = Promise.resolve()
    .then(work)
    .catch((e) => console.error("background: failed", { message: e?.message }))
    .finally(() => running.delete(p));
  running.add(p);
  globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil?.(p);
}

/** Waits for everything still running. For tests. */
export async function settled() {
  while (running.size) await Promise.all(running);
}
