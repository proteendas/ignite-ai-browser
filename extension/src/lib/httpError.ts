/**
 * Provider and Studio APIs answer in JSON. An HTML page in reply means the API was never reached:
 * a company proxy, firewall, web filter or captive portal answered with its own page instead.
 * Quoting that page as the error shows the user markup and blames their API key.
 */
export function isBlockPage(res: Response, text: string): boolean {
  return /text\/html/i.test(res.headers.get('content-type') ?? '') || /<(!doctype|html|head|body|script)[\s>]/i.test(text);
}

/** What happened, and the host to ask IT to allow. */
export function blockedMessage(label: string, res: Response): string {
  let host = '';
  try {
    host = new URL(res.url).host;
  } catch {
    // keep it generic
  }
  return (
    `${label} never got the request (${res.status}): a proxy, firewall or web filter on this network ` +
    `answered with its own page. Try another network, or ask your IT team to allow ${host || 'the service'}.`
  );
}
