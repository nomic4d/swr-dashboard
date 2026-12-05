import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { getPortalRole } from "@/pages/portalUtils";

type Recipient = { id: string; name: string; email?: string | null };
type EventOption = { id: string; title?: string | null; event_date?: string | null; event_number?: number | null };

const validEmail = (value?: string | null) => Boolean(value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()));

const EmailPanel = ({ recipients, events = [] }: { recipients: Recipient[]; events?: EventOption[] }) => {
  const { user } = useAuth();
  const role = getPortalRole(user?.email, user?.user_metadata?.role);
  const senderLabel = role === "manager" ? "Manager" : role === "admin" ? "Admin" : "Staff";
  const withEmail = useMemo(() => recipients.filter((person) => validEmail(person.email)), [recipients]);
  const [eventId, setEventId] = useState("");
  const [subject, setSubject] = useState("SWR PRM - Event Reminder");
  const [body, setBody] = useState("Hello,\n\nThis is a reminder about an upcoming SWR event.\n\nPlease confirm your attendance.\n\nBest regards,\nSWR PRM Team");
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current || withEmail.length === 0) return;
    setPicked(withEmail.map((person) => person.id));
    seeded.current = true;
  }, [withEmail]);

  const applyEvent = (id: string) => {
    setEventId(id);
    const event = events.find((item) => item.id === id);
    if (!event) return;
    const when = event.event_date ? format(new Date(event.event_date), "MMMM d, yyyy") : "the announced date";
    setSubject(`Reminder: ${event.title || "SWR event"}`);
    setBody(`Hello,\n\nThis is a reminder for ${event.title || "the upcoming event"} on ${when}.\n\nPlease confirm your attendance.\n\nBest regards,\nSWR PRM Team`);
  };

  const send = async () => {
    const chosen = withEmail.filter((person) => picked.includes(person.id));
    if (!subject.trim() || !body.trim()) {
      toast.error("Enter a subject and a message");
      return;
    }
    const emails = [...new Set(chosen.map((person) => person.email!.trim()))];
    if (!emails.length) {
      toast.error("Select people from the staff list");
      return;
    }
    setSending(true);
    try {
      const response = await fetch("/api/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: subject.trim(), body, to: emails }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The email was not sent");
      toast.success(`Message sent from ${senderLabel} to ${emails.length} staff`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The email was not sent");
    } finally {
      setSending(false);
    }
  };

  const allPicked = withEmail.length > 0 && picked.length === withEmail.length;
  const recipientCount = picked.length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Email</h2>
          <p className="mt-1 text-sm text-muted-foreground">From: {senderLabel}. What you write here is what staff will receive. Select all includes the full SWR list.</p>
        </div>
        {events.length > 0 && (
          <select
            value={eventId}
            onChange={(e) => applyEvent(e.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Pick an event to fill the message</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.event_number ? `#${event.event_number} · ` : ""}{event.title}
              </option>
            ))}
          </select>
        )}
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} />
        <Button type="button" onClick={send} disabled={sending || !recipientCount || !subject.trim() || !body.trim()} className="gap-2">
          <Send className="h-4 w-4" /> {sending ? "Sending..." : `Send to ${recipientCount || "all"}`}
        </Button>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>{picked.length} of {withEmail.length} staff</span>
          <button
            type="button"
            className="font-medium text-primary"
            onClick={() => setPicked(allPicked ? [] : withEmail.map((person) => person.id))}
          >
            {allPicked ? "Clear" : "Select all"}
          </button>
        </div>
        <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
          {withEmail.map((person) => (
            <label key={person.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={picked.includes(person.id)}
                  onChange={(e) => setPicked((current) => e.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id))}
                />
                {person.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">{person.email}</span>
            </label>
          ))}
          {withEmail.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No staff email addresses yet.</p>}
        </div>
      </div>
    </div>
  );
};

export default EmailPanel;
