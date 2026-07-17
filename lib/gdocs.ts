/** Fetch public "anyone with link" Google Docs as plain text. No auth. */
export async function fetchGdoc(url: string): Promise<string | null> {
  const id = url.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!id) return null;
  const r = await fetch(
    `https://docs.google.com/document/d/${id}/export?format=txt`,
    { redirect: "follow" }
  );
  return r.ok ? await r.text() : null;
}
