/** Trades a pairing code from the hub admin for this device's own hub key. */
export async function pairWithHub(hubUrl: string, code: string, name: string): Promise<{ key: string; deviceId: string }> {
  let res: Response;
  try {
    res = await fetch(`${hubUrl}/api/v1/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim(), name: name.trim() }) });
  } catch {
    throw new Error("Can't reach the server.");
  }
  if (!res.ok) throw new Error({ 401: 'Code is wrong or expired.', 429: 'Too many failed attempts from this network; wait 10 minutes.' }[res.status] ?? `Server answered ${res.status}.`);
  return res.json();
}
