import { google, gmail_v1 } from "googleapis";

export function isGmailConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN
  );
}

function getGmailClient() {
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  oauth2.setCredentials({
    refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
  });
  return google.gmail({ version: "v1", auth: oauth2 });
}

function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractBody(payload: gmail_v1.Schema$MessagePart | undefined): string {
  if (!payload) return "";

  if (payload.body?.data) {
    const text = decodeBase64Url(payload.body.data);
    if (payload.mimeType === "text/html") return stripHtml(text);
    return text;
  }

  const parts = payload.parts ?? [];
  for (const part of parts) {
    if (part.mimeType === "text/plain" && part.body?.data) {
      return decodeBase64Url(part.body.data);
    }
  }
  for (const part of parts) {
    const nested = extractBody(part);
    if (nested) return nested;
  }
  for (const part of parts) {
    if (part.mimeType === "text/html" && part.body?.data) {
      return stripHtml(decodeBase64Url(part.body.data));
    }
  }

  return "";
}

export type GmailMessage = {
  id: string;
  subject: string;
  body: string;
  snippet: string;
};

export async function listRecentMessages(): Promise<GmailMessage[]> {
  const gmail = getGmailClient();
  const list = await gmail.users.messages.list({
    userId: "me",
    q: "newer_than:1d",
    maxResults: 20,
  });

  const ids = list.data.messages?.map((m) => m.id).filter(Boolean) as string[];
  if (!ids?.length) return [];

  const results: GmailMessage[] = [];
  for (const id of ids) {
    const full = await gmail.users.messages.get({
      userId: "me",
      id,
      format: "full",
    });
    const body = extractBody(full.data.payload);
    const snippet = full.data.snippet ?? "";
    const headers = full.data.payload?.headers ?? [];
    const subject =
      headers.find((h) => h.name?.toLowerCase() === "subject")?.value?.trim() ||
      "(no subject)";
    results.push({
      id,
      subject,
      body: body || snippet,
      snippet,
    });
  }

  return results;
}
