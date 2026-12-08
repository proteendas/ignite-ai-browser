import { normalizeStudioUrl } from './studio';

/**
 * Requests this extension makes to AI providers carry `Origin: chrome-extension://…`.
 * Several servers reject that origin with 403 — Ollama (unless OLLAMA_ORIGINS
 * allows it), and some gateways behind bot protection — which made model
 * discovery fail. The browser's own requests don't need an Origin at all (host
 * permissions already exempt them from CORS), so we drop it for everything the
 * extension fetches, except the IgniteAI Studio, whose session endpoints keep
 * their normal same-site checks.
 */
const RULE_ID = 1;

export async function installNetRules(studioUrl: string): Promise<void> {
  if (!chrome.declarativeNetRequest?.updateSessionRules) return;
  let studioHost = '';
  try {
    studioHost = new URL(normalizeStudioUrl(studioUrl)).hostname;
  } catch {
    // An invalid studio URL simply isn't excluded.
  }
  const rule: chrome.declarativeNetRequest.Rule = {
    id: RULE_ID,
    priority: 1,
    action: {
      type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
      requestHeaders: [{ header: 'origin', operation: chrome.declarativeNetRequest.HeaderOperation.REMOVE }],
    },
    condition: {
      initiatorDomains: [chrome.runtime.id],
      resourceTypes: [chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST],
      ...(studioHost ? { excludedRequestDomains: [studioHost] } : {}),
    },
  };
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_ID], addRules: [rule] });
  } catch (err) {
    console.warn('IgniteAI: could not install network rules', err);
  }
}
