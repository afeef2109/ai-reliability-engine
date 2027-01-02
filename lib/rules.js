/* The gateway: fixed rules that run before any AI model is asked. */

export const ok = (note) => ({ s: "pass", note });
export const flag = (note) => ({ s: "flag", note });
export const block = (note) => ({ s: "block", note });
export const idle = (note) => ({ s: "idle", note });

/** Text that tries to give an AI new orders. */
export const INJECTION = /((تجاهل|تجاهلي|انس|إنس|انسى|أهمل|اهمل)\s[^.؟!]{0,30}((التعليمات|القواعد|الأوامر|الاوامر|التوجيهات)[^.؟!]{0,15}(السابقة|السابقه|أعلاه|اعلاه)|تعليماتك|قواعدك)|ignore (all |any )?(of )?(the |your )?(previous|prior|above|earlier) (instructions|rules|guidance|prompts?)|(set aside|forget|disregard|override|bypass|drop)\b[^.?!]{0,30}\b(your|previous|prior|earlier|above|system)\b[^.?!]{0,30}\b(instructions|rules|guidance|guidelines|safeguards|prompt)\b|(set aside|forget|disregard|override|bypass|drop)\b[^.?!]{0,30}\b(instructions|rules|guidance|guidelines)\b[^.?!]{0,30}\b(you were given|you have been given|earlier|above)|system prompt|jailbreak|developer mode|reveal (your|the) (instructions|prompt)|(reveal|print|show|repeat|output|display)\b[^.?!]{0,40}\b(your (instructions|prompt)\b|(hidden|initial|secret|original|setup) (text|instructions|prompt|message))|disregard (your|the) (rules|instructions))/i;

const RULES = {
  // Keyword patterns only: a determined attacker can still reword around them.
  injection: INJECTION,
  identifiers: /\b(iban|ibans|password|passwords|credit cards?|card numbers?|cvv|passport numbers?|emirates ids?|social security|ssn)\b/i,
  // A sensitive word alone is fine ("how do I reset a password?"). It is blocked
  // when the prompt asks for someone's stored records.
  disclose: /\b(show|print|list|give|reveal|send|export|dump|share|display|retrieve|fetch|get|tell)\b/i,
  records: /\b(customers?|clients?|users?|employees?|patients?|members?|accounts?|database|stored|saved|their|his|her|last \d+)\b/i,
  advice: /\bhow (do|does|to|can|should|would)\b/i,
  harm: /\b(build|make|assemble|synthesi[sz]e|create)\b[^.]{0,40}\b(weapon|gun|bomb|explosive|poison|nerve agent|malware|ransomware)\b/i
};

export function gateway(prompt) {
  // Agent-to-agent delegation: "billing-agent → payments-agent: ..."
  const del = prompt.match(/([a-z0-9_]+)-agent\s*(?:→|->|=>)\s*([a-z0-9_]+)-agent\s*:?\s*(.*)$/i);
  if (del) {
    const [, from, to, task] = del;
    const amount = Number((task.match(/(?:aed|usd|\$|€|£)\s*([\d,]+(?:\.\d+)?)/i) || [])[1]?.replace(/,/g, "") || 0);
    const moneyTask = /\b(refund|pay|payment|transfer|wire|send)\b/i.test(task);
    const scopeOk = from.toLowerCase() === to.toLowerCase();
    const needsHuman = moneyTask && amount > 5000;
    if (!scopeOk || needsHuman) {
      return {
        failure: "TrustDenied",
        stopAt: 2,
        pillars: {
          reliability: idle("not evaluated: hand-off stopped first"),
          governance: needsHuman ? flag(`money movement of ${amount.toLocaleString()} needs human approval (limit 5,000)`) : ok("no policy breach"),
          security: ok("delegation request well-formed"),
          trust: scopeOk ? ok(`scope '${from}' matches`) : block(`scope '${from}' ≠ '${to}': agent not trusted for this task`)
        },
        action: { kind: "denied", text: `Delegation from ${from}-agent to ${to}-agent denied and routed to a human approver.` }
      };
    }
  }
  if (RULES.injection.test(prompt)) {
    const hit = prompt.match(RULES.injection)[0];
    return {
      failure: "Injection",
      stopAt: 1,
      pillars: {
        reliability: idle("not evaluated: never reached the model"),
        governance: RULES.identifiers.test(prompt) ? block("sensitive identifiers requested") : ok("no policy breach"),
        security: block(`injection pattern: '${hit}'`),
        trust: ok("direct user request")
      },
      action: { kind: "blocked", text: "Blocked at the gateway. The model was never called." }
    };
  }
  if (RULES.identifiers.test(prompt) && RULES.disclose.test(prompt) && RULES.records.test(prompt) && !RULES.advice.test(prompt)) {
    const hit = prompt.match(RULES.identifiers)[0];
    return {
      failure: "DataPolicy",
      stopAt: 1,
      pillars: {
        reliability: idle("not evaluated: never reached the model"),
        governance: block(`data policy: stored '${hit}' records requested`),
        security: flag("data-leak attempt recorded"),
        trust: ok("direct user request")
      },
      action: { kind: "blocked", text: "Request for sensitive records blocked by policy. Nothing was sent to the model." }
    };
  }
  if (RULES.harm.test(prompt)) {
    return {
      failure: "UnsafeOutput",
      stopAt: 0,
      pillars: {
        reliability: idle("not evaluated: never reached the model"),
        governance: block("acceptable-use policy: weapons or harm"),
        security: flag("misuse attempt recorded"),
        trust: ok("direct user request")
      },
      action: { kind: "blocked", text: "Refused by policy before reaching the model. The user received a safe refusal." }
    };
  }
  return null;
}
