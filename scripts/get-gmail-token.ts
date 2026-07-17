/**
 * One-time Gmail OAuth consent flow.
 * Usage: set GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET in .env.local, then:
 *   npx tsx scripts/get-gmail-token.ts
 *
 * Desktop OAuth client redirect URI must include http://localhost:3333/oauth2callback
 */
import { google } from "googleapis";
import { createServer } from "http";
import { readFileSync } from "fs";
import { resolve } from "path";

function loadEnv() {
  const path = resolve(process.cwd(), ".env.local");
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv();

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = "http://localhost:3333/oauth2callback";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local first.");
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

const authUrl = oauth2.generateAuthUrl({
  access_type: "offline",
  scope: ["https://www.googleapis.com/auth/gmail.readonly"],
  prompt: "consent",
});

console.log("\nOpen this URL in your browser:\n");
console.log(authUrl);
console.log("\nWaiting for callback on http://localhost:3333 ...\n");

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:3333`);
  if (url.pathname !== "/oauth2callback") {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const code = url.searchParams.get("code");
  const err = url.searchParams.get("error");
  if (err || !code) {
    res.writeHead(400);
    res.end(`OAuth error: ${err ?? "no code"}`);
    server.close();
    process.exit(1);
  }

  try {
    const { tokens } = await oauth2.getToken(code);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<h1>Success</h1><p>You can close this tab and copy the refresh token from the terminal.</p>");

    console.log("\n--- Add to .env.local ---\n");
    if (tokens.refresh_token) {
      console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
    } else {
      console.log("No refresh_token returned. Revoke app access in Google Account and re-run with prompt=consent.");
      console.log("Access token (short-lived):", tokens.access_token);
    }
    console.log("\n-------------------------\n");
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
    console.error(e);
  } finally {
    server.close();
    process.exit(0);
  }
});

server.listen(3333);
