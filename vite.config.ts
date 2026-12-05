import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { componentTagger } from "lovable-tagger";

const SENDER_ROLE = "Manager";

const sendMail = (subject: string, body: string, to: string[]) =>
  new Promise<string>((resolve, reject) => {
    const bodyFile = join(tmpdir(), `swr-mail-${Date.now()}.txt`);
    writeFileSync(bodyFile, body, "utf8");
    const script = `on run argv
  set theSubject to item 1 of argv
  set bodyFile to item 2 of argv
  set theBody to read POSIX file bodyFile as «class utf8»
  set fromName to item 3 of argv
  tell application "Mail"
    set fromAddress to ""
    repeat with acct in accounts
      try
        set candidate to user name of acct as string
        if candidate contains "@" and fromAddress is "" then set fromAddress to candidate
      end try
    end repeat
    if fromAddress is "" then error "No mailbox was found on this computer"
    set msg to make new outgoing message with properties {visible:false, subject:theSubject, content:theBody, sender:fromName & " <" & fromAddress & ">"}
    tell msg
      repeat with i from 4 to (count of argv)
        if (item i of argv) is not fromAddress then
          make new to recipient at end of to recipients with properties {address:(item i of argv)}
        end if
      end repeat
      if (count of to recipients) is 0 then error "Select at least one staff member"
      delay 1
      send
    end tell
  end tell
  return fromName
end run`;
    execFile("osascript", ["-e", script, subject, bodyFile, SENDER_ROLE, ...to], { timeout: 60000 }, (error, stdout, stderr) => {
      try { unlinkSync(bodyFile); } catch { /* already gone */ }
      if (error) reject(new Error(stderr?.trim() || error.message));
      else resolve(String(stdout || "").trim() || SENDER_ROLE);
    });
  });

type InboxRow = {
  id: string;
  conversation_id: string;
  recipient_key: string;
  staff_name: string;
  author_name: string;
  author_role: "manager" | "staff";
  body: string;
  read_at: string | null;
  created_at: string;
};

const inboxFile = join(__dirname, "data", "app-inbox.json");

const readInbox = (): InboxRow[] => {
  try {
    return JSON.parse(readFileSync(inboxFile, "utf8"));
  } catch {
    return [];
  }
};

const writeInbox = (rows: InboxRow[]) => {
  mkdirSync(join(__dirname, "data"), { recursive: true });
  writeFileSync(inboxFile, JSON.stringify(rows, null, 2));
};

const localInbox = (): Plugin => ({
  name: "local-inbox",
  configureServer(server) {
    server.middlewares.use("/api/inbox", (req, res) => {
      const send = (status: number, payload: unknown) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(payload));
      };
      if (req.method === "GET") {
        const url = new URL(req.url || "/", "http://localhost");
        const recipient = url.searchParams.get("recipient");
        const rows = readInbox().filter((row) => !recipient || row.recipient_key === recipient);
        send(200, { messages: rows });
        return;
      }
      if (req.method !== "POST") {
        send(405, { error: "Method not allowed" });
        return;
      }
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
          const rows = readInbox();
          if (payload.action === "send") {
            const authorName = String(payload.authorName || "Manager").trim() || "Manager";
            const text = String(payload.body || "").trim();
            const recipients = Array.isArray(payload.recipients) ? payload.recipients : [];
            const people = recipients
              .map((person: { id?: unknown; name?: unknown }) => ({ id: String(person.id || "").trim(), name: String(person.name || "").trim() }))
              .filter((person: { id: string; name: string }) => person.id && person.name);
            if (!text || !people.length) {
              send(400, { error: "A message and at least one staff member are required." });
              return;
            }
            people.forEach((person: { id: string; name: string }) => {
              rows.push({
                id: randomUUID(),
                conversation_id: randomUUID(),
                recipient_key: person.id,
                staff_name: person.name,
                author_name: authorName,
                author_role: "manager",
                body: text,
                read_at: null,
                created_at: new Date().toISOString(),
              });
            });
            writeInbox(rows);
            send(200, { sent: people.length });
            return;
          }
          if (payload.action === "reply") {
            const text = String(payload.body || "").trim();
            const conversationId = String(payload.conversationId || "");
            const existing = rows.find((row) => row.conversation_id === conversationId);
            if (!text || !existing) {
              send(400, { error: "A conversation is required to reply." });
              return;
            }
            const authorRole = payload.authorRole === "manager" ? "manager" : "staff";
            rows.push({
              id: randomUUID(),
              conversation_id: conversationId,
              recipient_key: existing.recipient_key,
              staff_name: existing.staff_name,
              author_name: String(payload.authorName || (authorRole === "manager" ? "Manager" : existing.staff_name)).trim(),
              author_role: authorRole,
              body: text,
              read_at: null,
              created_at: new Date().toISOString(),
            });
            writeInbox(rows);
            send(200, { ok: true });
            return;
          }
          if (payload.action === "delete") {
            const id = String(payload.id || "");
            const conversationId = String(payload.conversationId || "");
            const next = payload.all
              ? []
              : id
                ? rows.filter((row) => row.id !== id)
                : conversationId
                  ? rows.filter((row) => row.conversation_id !== conversationId)
                  : rows;
            writeInbox(next);
            send(200, { ok: true, left: next.length });
            return;
          }
          if (payload.action === "read") {
            const conversationId = String(payload.conversationId || "");
            rows.forEach((row) => {
              if (row.conversation_id === conversationId && row.author_role === "staff" && !row.read_at) row.read_at = new Date().toISOString();
            });
            writeInbox(rows);
            send(200, { ok: true });
            return;
          }
          send(400, { error: "Unknown action" });
        } catch (error) {
          send(500, { error: error instanceof Error ? error.message : "Could not save the inbox" });
        }
      });
    });
  },
});

const readJson = (req: import("node:http").IncomingMessage) =>
  new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch (error) { reject(error); }
    });
  });

const localMail = (): Plugin => ({
  name: "local-mail",
  configureServer(server) {
    server.middlewares.use("/api/send-email", async (req, res) => {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end();
        return;
      }
      try {
        const payload = await readJson(req);
        const subject = String(payload.subject || "").trim();
        const body = String(payload.body || "").trim();
        const to = [...new Set((Array.isArray(payload.to) ? payload.to : []).map((item: unknown) => String(item).trim()))]
          .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.toLowerCase() !== "nom.studios@gmail.com");
        if (!subject || !body || !to.length || to.length > 120) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "A subject, a message, and at least one email are required." }));
          return;
        }
        const from = await sendMail(subject, body, to);
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ sent: to.length, from }));
      } catch (error) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : "The email was not sent" }));
      }
    });
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), localInbox(), localMail(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ["react", "react-dom", "react-router-dom"],
          ui: ["@radix-ui/react-dialog", "@radix-ui/react-select", "@radix-ui/react-tabs", "@radix-ui/react-switch", "@radix-ui/react-popover", "@radix-ui/react-dropdown-menu", "@radix-ui/react-avatar", "@radix-ui/react-toast"],
          query: ["@tanstack/react-query"],
          supabase: ["@supabase/supabase-js"],
        },
      },
    },
  },
}));
