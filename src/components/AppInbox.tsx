import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Send, UserPlus } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { canAccessManager, getPortalRole } from "@/pages/portalUtils";

type Person = { id: string; name: string; email?: string | null };
type InboxRow = {
  id: string;
  conversation_id: string;
  recipient_key: string;
  staff_name: string;
  author_name: string;
  author_role: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

const OUTLOOK_SENDER = "http://127.0.0.1:47321/send";

async function sendAsAsifOutlook(subject: string, body: string, to: string[]) {
  let response: Response;
  try {
    response = await fetch(OUTLOOK_SENDER, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, body, to }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("Outlook ne jawab nahi diya. Sender window khuli rakho aur Outlook ka Allow dabao.");
    }
    throw new Error("SENDER_OFF");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Outlook ne email nahi bheji");
  return String(result.from || "asif@adb.org");
}

function downloadAsifOutlookFile(subject: string, body: string, to: string[]) {
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ subject, body, to }))));
  const script = `
$ErrorActionPreference = 'Stop'
$json = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}'))
$m = $json | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$acct = $null
foreach ($a in @($outlook.Session.Accounts)) {
  if ([string]$a.SmtpAddress -eq 'asif@adb.org') { $acct = $a }
}
if (-not $acct) { Write-Host 'Outlook mein asif@adb.org login nahi hai.'; Read-Host 'Enter dabao'; exit 1 }
$mail = $outlook.CreateItem(0)
$mail.SendUsingAccount = $acct
$mail.Subject = [string]$m.subject
$mail.Body = [string]$m.body
foreach ($addr in @($m.to)) {
  $recip = $mail.Recipients.Add([string]$addr)
  $recip.Type = 1
}
[void]$mail.Recipients.ResolveAll()
$mail.Send()
Write-Host ('Email ' + $acct.SmtpAddress + ' se chali gayi')
Start-Sleep -Seconds 2
`.trim();
  const bat = [
    "@echo off",
    "title Asif email",
    "powershell -STA -NoProfile -ExecutionPolicy Bypass -Command \"$c = Get-Content -LiteralPath '%~f0' -Raw; $s = $c.Substring($c.IndexOf('::' + 'PS::') + 6); Invoke-Expression $s\"",
    "goto :eof",
    "::PS::",
    script,
    "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([bat], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Send-Asif-Email.bat";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const AppInbox = ({ people = [] }: { people?: Person[] }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const role = getPortalRole(user?.email, user?.user_metadata?.role);
  const isManager = canAccessManager(role);
  const [box, setBox] = useState<"inbox" | "write">(isManager ? "write" : "inbox");
  const [subject, setSubject] = useState("SWR PRM");
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<Person[]>([]);

  const { data: identity } = useQuery({
    queryKey: ["inbox-identity", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const email = user?.email || "";
      const staffRow = email
        ? await supabase.from("staff").select("id, name").eq("email", email).maybeSingle()
        : { data: null };
      const managerName = "Asif";
      const myName = isManager ? managerName : (staffRow.data?.name || "Staff");
      const keys = [staffRow.data?.id].filter((value): value is string => Boolean(value));
      return { managerName, myName, keys };
    },
  });

  const { data: messages = [], error: inboxError } = useQuery({
    queryKey: ["inbox-messages", isManager, identity?.keys.join("|")],
    enabled: isManager || Boolean(identity),
    refetchInterval: 8000,
    queryFn: async () => {
      const response = await fetch("/api/inbox");
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Inbox nahi khula");
      const rows = (result.messages || []) as InboxRow[];
      if (isManager) return rows;
      const keys = new Set(identity?.keys || []);
      return rows.filter((row) => keys.has(row.recipient_key));
    },
  });

  const threads = useMemo(() => {
    const grouped = new Map<string, InboxRow[]>();
    messages.forEach((row) => {
      const list = grouped.get(row.conversation_id) || [];
      list.push(row);
      grouped.set(row.conversation_id, list);
    });
    return [...grouped.entries()]
      .map(([id, items]) => ({
        id,
        items,
        staffName: items[0]?.staff_name || "Staff",
        last: items[items.length - 1],
        unread: items.some((item) => item.author_role === "staff" && !item.read_at),
      }))
      .sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
  }, [messages]);

  const openThread = threads.find((thread) => thread.id === openId) || threads[0] || null;
  const marked = useRef("");

  useEffect(() => {
    if (!isManager || !openThread?.unread) return;
    const token = `${openThread.id}:${openThread.items.filter((item) => item.author_role === "staff" && !item.read_at).map((item) => item.id).join()}`;
    if (marked.current === token) return;
    marked.current = token;
    fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read", conversationId: openThread.id }),
    }).then(() => queryClient.invalidateQueries({ queryKey: ["inbox-messages"] }));
  }, [isManager, openThread, queryClient]);

  const list = useMemo(() => {
    const seen = new Set(people.map((person) => person.id));
    return [...people, ...added.filter((person) => !seen.has(person.id))];
  }, [people, added]);
  const allPicked = list.length > 0 && picked.length === list.length;

  const addUser = async () => {
    const name = newName.trim();
    const email = newEmail.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Naam aur sahi email likho");
      return;
    }
    if (list.some((person) => person.email?.toLowerCase() === email.toLowerCase())) {
      toast.error("Yeh user pehle se list mein hai");
      return;
    }
    setAdding(true);
    const { data, error } = await supabase.from("staff").insert({
      name,
      email,
      phone_number: "N/A",
      is_active: true,
    }).select("id, name, email").single();
    setAdding(false);
    if (error || !data) {
      toast.error(error?.message || "User add nahi hua");
      return;
    }
    setAdded((current) => [...current, data]);
    setPicked((current) => [...current, data.id]);
    setNewName("");
    setNewEmail("");
    queryClient.invalidateQueries({ queryKey: ["staff"] });
    toast.success(`${name} list mein add ho gaya`);
  };

  const sendNew = async () => {
    const chosen = list.filter((person) => picked.includes(person.id));
    const emails = [...new Set(chosen.map((person) => person.email?.trim() || "").filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))];
    if (!subject.trim() || !body.trim() || !chosen.length) {
      toast.error("Message likho aur staff select karo");
      return;
    }
    if (!emails.length) {
      toast.error("Select kiye hue logon ke paas email nahi hai");
      return;
    }
    setSending(true);
    let from = "asif@adb.org";
    try {
      from = await sendAsAsifOutlook(subject.trim(), body.trim(), emails);
    } catch (error) {
      setSending(false);
      const message = error instanceof Error ? error.message : "";
      if (message !== "SENDER_OFF") {
        toast.error(message || "Email nahi gayi");
        return;
      }
      downloadAsifOutlookFile(subject.trim(), body.trim(), emails);
      toast.success("Send-Asif-Email.bat download ho gayi. Asif ke Windows par us file ko double-click karo. Email asif@adb.org se chali jayegi.");
      return;
    }
    await fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "send",
        authorName: "Asif",
        body: `${subject.trim()}\n\n${body.trim()}`,
        recipients: chosen.map((person) => ({ id: person.id, name: person.name })),
      }),
    }).catch(() => null);
    setSending(false);
    setBody("");
    setPicked([]);
    setBox("inbox");
    queryClient.invalidateQueries({ queryKey: ["inbox-messages"] });
    toast.success(`Email ${from} se ${emails.length} logon ko chali gayi`);
  };

  const sendReply = async () => {
    if (!openThread || !reply.trim()) return;
    setSending(true);
    const response = await fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reply",
        conversationId: openThread.id,
        authorName: isManager ? (identity?.managerName || "Manager") : (identity?.myName || openThread.staffName),
        authorRole: isManager ? "manager" : "staff",
        body: reply.trim(),
      }),
    });
    const result = await response.json().catch(() => ({}));
    setSending(false);
    if (!response.ok) {
      toast.error(result.error || "Reply nahi gayi");
      return;
    }
    setReply("");
    queryClient.invalidateQueries({ queryKey: ["inbox-messages"] });
    toast.success(isManager ? "Reply chali gayi" : "Reply manager ke inbox mein chali gayi");
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-2xl font-bold text-foreground">Messages</h2>
        {inboxError && <p className="mt-2 text-sm text-destructive">{inboxError.message}</p>}
        <p className="mt-1 text-sm text-muted-foreground">
          {isManager
            ? "Right side se select karo. Email Asif ke Windows Outlook se jayegi, asif@adb.org se."
            : `${identity?.managerName || "Manager"} ke messages yahin hain. Reply seedha unke inbox mein jayega.`}
        </p>
      </div>
      {isManager && (
        <div className="flex gap-2">
          <button type="button" onClick={() => setBox("inbox")} className={`rounded-full px-4 py-1.5 text-sm font-medium ${box === "inbox" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>Inbox</button>
          <button type="button" onClick={() => setBox("write")} className={`rounded-full px-4 py-1.5 text-sm font-medium ${box === "write" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>New message</button>
        </div>
      )}

      {isManager && box === "write" ? (
        <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-3 rounded-xl border bg-card p-4">
            <Input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject" />
            <Textarea value={body} onChange={(event) => setBody(event.target.value)} rows={8} placeholder="Message" />
            <Button type="button" onClick={sendNew} disabled={sending || !picked.length || !subject.trim() || !body.trim()} className="gap-2">
              <Send className="h-4 w-4" /> {sending ? "Sending..." : `Send to ${picked.length || "staff"}`}
            </Button>
            <p className="text-xs text-muted-foreground">
              Send par file download hogi. Asif ke Windows par us file ko double-click karo. Email asif@adb.org se jayegi.
            </p>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="mb-3 space-y-2 border-b pb-3">
              <p className="text-sm font-semibold">Add user</p>
              <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Name" />
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addUser(); } }}
                  placeholder="email@adb.org"
                />
                <Button type="button" variant="outline" className="shrink-0 gap-2" onClick={addUser} disabled={adding}>
                  <UserPlus className="h-4 w-4" /> {adding ? "Adding..." : "Add"}
                </Button>
              </div>
            </div>
            <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{picked.length} of {list.length} staff</span>
              <button type="button" className="font-medium text-primary" onClick={() => setPicked(allPicked ? [] : list.map((person) => person.id))}>
                {allPicked ? "Clear" : "Select all"}
              </button>
            </div>
            <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
              {list.map((person) => (
                <label key={person.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={picked.includes(person.id)}
                    onChange={(event) => setPicked((current) => event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id))}
                  />
                  <span className="min-w-0 flex-1 truncate">{person.name}</span>
                  {person.email && <span className="max-w-[140px] truncate text-xs text-muted-foreground">{person.email}</span>}
                </label>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="max-h-[560px] space-y-1.5 overflow-y-auto rounded-xl border bg-card p-3">
            {threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                onClick={() => setOpenId(thread.id)}
                className={`w-full rounded-md border px-3 py-2 text-left ${openThread?.id === thread.id ? "border-primary bg-primary/5" : ""}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{isManager ? thread.staffName : thread.items.find((item) => item.author_role === "manager")?.author_name || "Manager"}</span>
                  {thread.unread && isManager && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">New</span>}
                </span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">{thread.last?.body}</span>
              </button>
            ))}
            {threads.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Abhi koi message nahi.</p>}
          </div>
          <div className="flex min-h-[360px] flex-col rounded-xl border bg-card p-4">
            {openThread ? (
              <>
                <p className="mb-3 text-sm font-semibold">{isManager ? openThread.staffName : "Manager"}</p>
                <div className="flex-1 space-y-3 overflow-y-auto">
                  {openThread.items.map((item) => (
                    <div key={item.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${item.author_role === "manager" ? "bg-primary/10" : "ml-auto bg-muted"}`}>
                      <p className="text-xs font-medium text-muted-foreground">{item.author_name}</p>
                      <p className="mt-1 whitespace-pre-line">{item.body}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground">{format(new Date(item.created_at), "MMM d, p")}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <Textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={2} placeholder="Reply" />
                  <Button type="button" onClick={sendReply} disabled={sending || !reply.trim()} className="shrink-0 gap-2">
                    <Send className="h-4 w-4" /> Reply
                  </Button>
                </div>
              </>
            ) : (
              <p className="m-auto text-sm text-muted-foreground">Koi conversation nahi.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AppInbox;
