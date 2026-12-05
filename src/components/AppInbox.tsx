import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Inbox, PenLine, Send, UserPlus, X } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { canAccessManager, getPortalRole } from "@/pages/portalUtils";
import { downloadAsifOutlookFile, sendAsAsifOutlook } from "@/lib/asifMail";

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

const AppInbox = ({ people = [] }: { people?: Person[] }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const role = getPortalRole(user?.email, user?.user_metadata?.role);
  const isManager = canAccessManager(role);
  const [box, setBox] = useState<"inbox" | "sent" | "write">(isManager ? "write" : "inbox");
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
      if (!response.ok) throw new Error(result.error || "Could not open the inbox");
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
        hasReply: items.some((item) => item.author_role === "staff"),
      }))
      .sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
  }, [messages]);

  const inboxThreads = threads.filter((thread) => !isManager || thread.hasReply);
  const sentThreads = threads.filter((thread) => thread.items.some((item) => item.author_role === "manager"));
  const visibleThreads = box === "sent" ? sentThreads : inboxThreads;
  const openThread = visibleThreads.find((thread) => thread.id === openId) || visibleThreads[0] || null;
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
      toast.error("Enter a name and a valid email");
      return;
    }
    if (list.some((person) => person.email?.toLowerCase() === email.toLowerCase())) {
      toast.error("This user is already in the list");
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
      toast.error(error?.message || "Could not add the user");
      return;
    }
    setAdded((current) => [...current, data]);
    setPicked((current) => [...current, data.id]);
    setNewName("");
    setNewEmail("");
    queryClient.invalidateQueries({ queryKey: ["staff"] });
    toast.success(`${name} was added to the list`);
  };

  const sendNew = async () => {
    const chosen = list.filter((person) => picked.includes(person.id));
    const emails = [...new Set(chosen.map((person) => person.email?.trim() || "").filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))];
    if (!subject.trim() || !body.trim() || !chosen.length) {
      toast.error("Write a message and select staff");
      return;
    }
    if (!emails.length) {
      toast.error("The selected people do not have an email address");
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
        toast.error(message || "The email was not sent");
        return;
      }
      downloadAsifOutlookFile(subject.trim(), body.trim(), emails);
      toast.success("Send-Asif-Email.bat was downloaded. On Asif's Windows PC, double-click that file. The email will be sent from asif@adb.org.");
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
    setBox("sent");
    queryClient.invalidateQueries({ queryKey: ["inbox-messages"] });
    toast.success(`Email sent from ${from} to ${emails.length} people`);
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
      toast.error(result.error || "The reply was not sent");
      return;
    }
    setReply("");
    queryClient.invalidateQueries({ queryKey: ["inbox-messages"] });
    toast.success(isManager ? "Reply sent" : "Reply sent to the manager's inbox");
  };

  const removeMessages = async (payload: { id?: string; conversationId?: string; all?: boolean }) => {
    const response = await fetch("/api/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", ...payload }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(result.error || "Could not delete");
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["inbox-messages"] });
    toast.success(payload.all ? "All messages were deleted" : "Message deleted");
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-2xl font-bold text-foreground">Messages</h2>
        {inboxError && <p className="mt-2 text-sm text-destructive">{inboxError.message}</p>}
        <p className="mt-1 text-sm text-muted-foreground">
          {isManager
            ? "Select people on the right. The email is sent from Asif's Windows Outlook, from asif@adb.org."
            : `Messages from ${identity?.managerName || "Manager"} are here. Your reply goes straight to their inbox.`}
        </p>
      </div>
      {isManager && (
        <div className="flex gap-3">
          <button type="button" onClick={() => setBox("write")} className={`inline-flex items-center gap-2 rounded-[4px] px-4 py-1.5 text-sm font-medium ${box === "write" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><PenLine className="h-4 w-4" /> New message</button>
          <button type="button" onClick={() => setBox("inbox")} className={`inline-flex items-center gap-2 rounded-[4px] px-4 py-1.5 text-sm font-medium ${box === "inbox" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Inbox className="h-4 w-4" /> Inbox</button>
          <button type="button" onClick={() => setBox("sent")} className={`inline-flex items-center gap-2 rounded-[4px] px-4 py-1.5 text-sm font-medium ${box === "sent" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Send className="h-4 w-4" /> Sent</button>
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
              Send downloads a file. On Asif's Windows PC, double-click that file. The email is sent from asif@adb.org.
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
            {isManager && messages.length > 0 && (
              <button type="button" className="mb-1 w-full rounded-md px-2 py-1 text-left text-xs font-medium text-destructive hover:bg-destructive/10" onClick={() => { if (window.confirm("Delete all messages?")) removeMessages({ all: true }); }}>
                Delete all
              </button>
            )}
            {visibleThreads.map((thread) => {
              const preview = (box === "inbox" ? [...thread.items].reverse().find((item) => item.author_role === "staff") : thread.items.find((item) => item.author_role === "manager")) || thread.last;
              return (
                <div key={thread.id} className={`flex items-start gap-1 rounded-md border px-2 py-2 ${openThread?.id === thread.id ? "border-primary bg-primary/5" : ""}`}>
                  <button type="button" onClick={() => setOpenId(thread.id)} className="min-w-0 flex-1 text-left">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{isManager ? thread.staffName : thread.items.find((item) => item.author_role === "manager")?.author_name || "Manager"}</span>
                      {thread.unread && box === "inbox" && isManager && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">New</span>}
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">{preview?.body}</span>
                  </button>
                  {isManager && (
                    <button type="button" aria-label="Delete conversation" className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => removeMessages({ conversationId: thread.id })}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            {visibleThreads.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">{box === "sent" ? "No sent messages." : isManager ? "No replies yet." : "No messages yet."}</p>}
          </div>
          <div className="flex min-h-[360px] flex-col rounded-xl border bg-card p-4">
            {openThread ? (
              <>
                <p className="mb-3 text-sm font-semibold">{isManager ? openThread.staffName : "Manager"}</p>
                <div className="flex-1 space-y-3 overflow-y-auto">
                  {(box === "inbox" && isManager ? openThread.items.filter((item) => item.author_role === "staff") : openThread.items).map((item) => (
                    <div key={item.id} className={`flex max-w-[85%] items-start gap-1 ${item.author_role === "manager" ? "" : "ml-auto"}`}>
                      <div className={`rounded-xl px-3 py-2 text-sm ${item.author_role === "manager" ? "bg-primary/10" : "bg-muted"}`}>
                        <p className="text-xs font-medium text-muted-foreground">{item.author_name}</p>
                        <p className="mt-1 whitespace-pre-line">{item.body}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">{format(new Date(item.created_at), "MMM d, p")}</p>
                      </div>
                      {isManager && (
                        <button type="button" aria-label="Delete message" className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => removeMessages({ id: item.id })}>
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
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
              <p className="m-auto text-sm text-muted-foreground">No conversation selected.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AppInbox;
