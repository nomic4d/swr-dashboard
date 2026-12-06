import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import { CalendarDays, MapPin, PencilLine, Phone, UserRound, Clock3, BedDouble, Navigation, Send, UserPlus, Loader2, Eye } from "lucide-react";
import { toast } from "sonner";
import { restrictedKeywords, themeForEvent, eventPhoto } from "./CalendarView";
import FizzySparks from "./FizzySparks";
import { downloadAsifOutlookFile, sendAsAsifOutlook } from "@/lib/asifMail";
import { calendarNewsletter } from "@/lib/calendarEmail";
import { EVENT_COLOR_DEFAULT, EVENT_COLORS, headerInk, readThemeColor } from "@/lib/eventColors";

type Member = { id: string; name: string; email?: string | null };

const DETAIL_LABELS = ["Organizer Phone", "Location Link", "Departure Time", "Arrival Time", "Night Stay", "Category", "Timings", "Organizer", "Theme Color"];

const readEventCopy = (event: any) => {
  const raw = typeof event?.description === "string" ? event.description : "";
  const pattern = new RegExp(`(${DETAIL_LABELS.join("|")}):\\s*`, "gi");
  const hits: { label: string; start: number; valueStart: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw))) {
    hits.push({ label: match[1].toLowerCase(), start: match.index, valueStart: pattern.lastIndex });
  }
  const fields: Record<string, string> = {};
  hits.forEach((hit, index) => {
    const end = hits[index + 1]?.start ?? raw.length;
    fields[hit.label] = raw.slice(hit.valueStart, end).replace(/\s+/g, " ").trim();
  });
  return {
    overview: (hits.length ? raw.slice(0, hits[0].start) : raw).trim(),
    category: event?.category || fields.category || "Event",
    timings: fields.timings || event?.start_time || "",
    locationLink: event?.location_link || fields["location link"] || "",
    organizer: event?.organizer_name || fields.organizer || "",
    phone: event?.organizer_phone || fields["organizer phone"] || "",
    departure: event?.departure_time || fields["departure time"] || "",
    arrival: event?.arrival_time || fields["arrival time"] || event?.end_time || "",
    nightStay: event?.is_night_stay === true || /^yes$/i.test(fields["night stay"] || ""),
    nightStayKnown: event?.is_night_stay != null || Boolean(fields["night stay"]),
  };
};

interface CalendarEventModalProps {
  event: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  isEditing: boolean;
  form: any;
  onFormChange: (value: any) => void;
  onSave: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  openNotify?: boolean;
}

const CalendarEventModal = ({ event, open, onOpenChange, canManage, isEditing, form, onFormChange, onSave, onStartEdit, onCancelEdit, openNotify }: CalendarEventModalProps) => {
  const queryClient = useQueryClient();
  const [membersOpen, setMembersOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [added, setAdded] = useState<Member[]>([]);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  useEffect(() => {
    if (!open) {
      setMembersOpen(false);
      return;
    }
    if (openNotify) setMembersOpen(true);
  }, [open, openNotify]);
  const { data: staffTable = [] } = useQuery({
    queryKey: ["staff"],
    enabled: open && isEditing,
    queryFn: async () => {
      const { data, error } = await supabase.from("staff").select("id, name, email").eq("is_active", true);
      if (error) throw error;
      return (data ?? []) as Member[];
    },
  });
  const members = useMemo(() => {
    const seen = new Set(staffTable.map((person) => person.id));
    return [...staffTable, ...added.filter((person) => !seen.has(person.id))];
  }, [staffTable, added]);
  const allPicked = members.length > 0 && picked.length === members.length;

  const closeDialog = (next: boolean) => {
    if (!next) {
      setMembersOpen(false);
      setPreviewOpen(false);
    }
    onOpenChange(next);
  };

  const addMember = async () => {
    const name = newName.trim();
    const email = newEmail.trim();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a name and a valid email");
      return;
    }
    if (members.some((person) => person.email?.toLowerCase() === email.toLowerCase())) {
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

  const sendNotice = async () => {
    const chosen = members.filter((person) => picked.includes(person.id));
    const emails = [...new Set(chosen.map((person) => person.email?.trim() || "").filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))];
    if (!chosen.length) {
      toast.error("Select at least one member");
      return;
    }
    if (!emails.length) {
      toast.error("The selected people do not have an email address");
      return;
    }
    const letter = calendarNewsletter({
      title: (form.title || event?.title || "Event").trim(),
      category: form.category,
      date: form.event_date ? format(new Date(`${String(form.event_date).slice(0, 10)}T12:00:00`), "MMMM d, yyyy") : "",
      timings: form.timings,
      location: form.location,
      mapLink: form.location_link,
      departure: form.departure_time,
      arrival: form.arrival_time,
      description: form.description,
      organizer: form.organizer_name,
      phone: form.organizer_phone,
      nightStay: Boolean(form.is_night_stay),
      imageUrl: eventPhoto({ title: form.title || event?.title, event_date: form.event_date, event_number: event?.event_number, month: event?.month }),
      themeGradient: themeForEvent({ title: form.title || event?.title, event_number: event?.event_number }).gradient,
      headerColor: /^#[0-9a-fA-F]{6}$/.test(form.theme_color || "") ? form.theme_color : EVENT_COLOR_DEFAULT,
    });
    const subject = `Calendar: ${letter.text.split("\n")[0] || "Event"}`;
    setSending(true);
    try {
      const from = await sendAsAsifOutlook(subject, letter.text, emails, letter.html);
      await fetch("/api/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          authorName: "Asif",
          body: `${subject}\n\n${letter.text}`,
          recipients: chosen.map((person) => ({ id: person.id, name: person.name })),
        }),
      }).catch(() => null);
      toast.success(`Notification sent from ${from} to ${emails.length} members`);
      setMembersOpen(false);
      setPicked([]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message !== "SENDER_OFF") {
        toast.error(message || "The email was not sent");
      } else {
        downloadAsifOutlookFile(subject, letter.text, emails, letter.html);
        toast.success("Send-Asif-Email.bat was downloaded. On Asif's Windows PC, double-click that file.");
        setMembersOpen(false);
      }
    } finally {
      setSending(false);
    }
  };

  if (!event) return null;
  const previewHtml = calendarNewsletter({
    title: (form.title || event.title || "Event").trim(),
    category: form.category,
    date: form.event_date ? format(new Date(`${String(form.event_date).slice(0, 10)}T12:00:00`), "MMMM d, yyyy") : "",
    timings: form.timings,
    location: form.location,
    mapLink: form.location_link,
    departure: form.departure_time,
    arrival: form.arrival_time,
    description: form.description,
    organizer: form.organizer_name,
    phone: form.organizer_phone,
    nightStay: Boolean(form.is_night_stay),
    imageUrl: eventPhoto({ title: form.title || event.title, event_date: form.event_date, event_number: event.event_number, month: event.month }),
    themeGradient: themeForEvent({ title: form.title || event.title, event_number: event.event_number }).gradient,
    headerColor: /^#[0-9a-fA-F]{6}$/.test(form.theme_color || "") ? form.theme_color : EVENT_COLOR_DEFAULT,
  }).html;
  const details = readEventCopy(event);
  const theme = themeForEvent(event);
  const Icon = theme.icon;
  const pickedColor = /^#[0-9a-fA-F]{6}$/.test(form.theme_color || "") ? form.theme_color : EVENT_COLOR_DEFAULT;
  const savedColor = readThemeColor(event);
  const headerColor = isEditing ? pickedColor : savedColor;
  const headerText = headerColor ? headerInk(headerColor) : "#ffffff";
  const dateStr = String(event.event_date || "").slice(0, 10);
  const today = format(new Date(), "yyyy-MM-dd");
  const when = dateStr ? format(new Date(`${dateStr}T12:00:00`), "MMMM d, yyyy") : "Date to be announced";
  const status = !dateStr
    ? "Date not set"
    : dateStr < today
      ? "Already happened"
      : dateStr === today
        ? "Happening today"
        : "Upcoming";
  const title = `${event.title || ""}`.toLowerCase();
  const showSparks = title.includes("fusion") || title.includes("cuisine") || title.includes("cultural");
  const mapHref = details.locationLink
    ? (/^https?:\/\//i.test(details.locationLink) ? details.locationLink : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(details.locationLink)}`)
    : "";

  return (
    <Dialog open={open} onOpenChange={closeDialog}>
      <DialogContent className={`flex max-h-[calc(100dvh-4.5rem)] w-[calc(100%-1rem)] flex-col overflow-hidden p-0 [&>button]:z-30 !top-1/2 ${previewOpen ? "max-w-2xl" : isEditing && membersOpen ? "max-w-6xl" : "max-w-3xl"}`}>
        {previewOpen ? (
          <div className="flex min-h-0 flex-1 flex-col bg-[#f4f4f5]">
            <div className="border-b bg-white px-6 py-4">
              <DialogTitle>Email preview</DialogTitle>
            </div>
            <iframe title="Calendar email preview" className="min-h-0 w-full flex-1 border-0 bg-[#f4f4f5]" srcDoc={previewHtml} />
            <div className="border-t bg-white p-3">
              <Button type="button" variant="outline" className="w-full" onClick={() => setPreviewOpen(false)}>Back to form</Button>
            </div>
          </div>
        ) : (
        <>
        {showSparks && <FizzySparks />}
        <div className={`relative shrink-0 px-6 py-5 ${headerColor ? "" : `bg-gradient-to-br ${theme.gradient} text-white`}`} style={headerColor ? { backgroundColor: headerColor, color: headerText } : undefined}>
          <div className="absolute -right-6 -top-8 opacity-20">
            <Icon className="h-32 w-32" strokeWidth={1.2} />
          </div>
          <DialogHeader className="relative space-y-2 text-left">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] opacity-80">{isEditing ? "Edit event" : (event.month || "Event")}</p>
            <DialogTitle className="text-2xl" style={{ color: headerText }}>{isEditing ? (form.title || event.title) : event.title}</DialogTitle>
            {!isEditing && (
              <p className="text-sm font-medium opacity-90">{status}{dateStr ? ` · ${when}` : ""}</p>
            )}
          </DialogHeader>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto ${isEditing && membersOpen ? "grid md:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]" : "space-y-4 p-6"}`}>
        {canManage && isEditing ? (
          <>
          <div className={`space-y-4 ${membersOpen ? "p-6" : ""}`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Event title</label>
                <Input value={form.title || ""} onChange={(e) => onFormChange({ ...form, title: e.target.value })} placeholder="Event title" />
                {restrictedKeywords.some((k) => (form.title || "").trim().toLowerCase().includes(k)) && (
                  <p className="mt-1 text-[11px] text-destructive">This title is restricted</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Category</label>
                <Input value={form.category || ""} onChange={(e) => onFormChange({ ...form, category: e.target.value })} placeholder="Category" />
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Header color</p>
              <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
                {EVENT_COLORS.map((color) => (
                  <button key={color} type="button" aria-label={color} onClick={() => onFormChange({ ...form, theme_color: color })} className={`h-6 w-6 shrink-0 rounded-full border border-black/10 ${String(pickedColor).toLowerCase() === color.toLowerCase() ? "ring-2 ring-offset-2 ring-slate-900" : ""}`} style={{ backgroundColor: color }} />
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 [@media(max-height:860px)]:!grid-cols-2">
              <div className="rounded-xl border bg-muted/40 p-3">
                <CalendarDays className="mb-2 h-4 w-4 text-primary" />
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">Date</label>
                <Input type="date" value={form.event_date || ""} onChange={(e) => onFormChange({ ...form, event_date: e.target.value })} />
                <label className="mb-1 mt-2 block text-[11px] uppercase tracking-wide text-muted-foreground">Timings</label>
                <Input value={form.timings || ""} onChange={(e) => onFormChange({ ...form, timings: e.target.value })} placeholder="06:00 Onwards" />
              </div>
              <div className="rounded-xl border bg-muted/40 p-3">
                <MapPin className="mb-2 h-4 w-4 text-primary" />
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">Location</label>
                <Input value={form.location || ""} onChange={(e) => onFormChange({ ...form, location: e.target.value })} placeholder="Location" />
                <label className="mb-1 mt-2 block text-[11px] uppercase tracking-wide text-muted-foreground">Map link</label>
                <Input value={form.location_link || ""} onChange={(e) => onFormChange({ ...form, location_link: e.target.value })} placeholder="islamabad or maps url" />
              </div>
              <div className="rounded-xl border bg-muted/40 p-3">
                <Clock3 className="mb-2 h-4 w-4 text-primary" />
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">Departure</label>
                <Input value={form.departure_time || ""} onChange={(e) => onFormChange({ ...form, departure_time: e.target.value })} placeholder="5:30 PM" />
                <label className="mb-1 mt-2 block text-[11px] uppercase tracking-wide text-muted-foreground">Arrival</label>
                <Input value={form.arrival_time || ""} onChange={(e) => onFormChange({ ...form, arrival_time: e.target.value })} placeholder="10:00 pm" />
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-[1.3fr_0.7fr]">
              <div className="rounded-xl border p-4">
                <label className="text-sm font-semibold">About this event</label>
                <Textarea className="mt-2" value={form.description || ""} onChange={(e) => onFormChange({ ...form, description: e.target.value })} rows={5} placeholder="Music night performance" />
              </div>
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-sm font-semibold">Organizer</p>
                <div className="mt-3 space-y-2">
                  <Input value={form.organizer_name || ""} onChange={(e) => onFormChange({ ...form, organizer_name: e.target.value })} placeholder="Name" />
                  <Input value={form.organizer_phone || ""} onChange={(e) => onFormChange({ ...form, organizer_phone: e.target.value })} placeholder="Phone" />
                  <label className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm">
                    <BedDouble className="h-4 w-4 text-primary" />
                    <input id="night-stay" type="checkbox" checked={Boolean(form.is_night_stay)} onChange={(e) => onFormChange({ ...form, is_night_stay: e.target.checked })} />
                    Night stay
                  </label>
                </div>
              </div>
            </div>
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 bg-background py-2">
              <Button variant="outline" className="shrink-0 whitespace-nowrap" onClick={onCancelEdit}>Cancel</Button>
              <Button type="button" variant="outline" className="shrink-0 gap-2 whitespace-nowrap" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-4 w-4" /> Preview
              </Button>
              <Button type="button" className="shrink-0 gap-2 whitespace-nowrap bg-orange-500 text-white hover:bg-orange-600" onClick={() => setMembersOpen(true)}>
                <Send className="h-4 w-4" /> Send Calendar notification to team
              </Button>
              <Button className="shrink-0 gap-2 whitespace-nowrap" onClick={onSave} disabled={restrictedKeywords.some((k) => (form.title || "").trim().toLowerCase().includes(k))}><PencilLine className="h-4 w-4" /> Update Event</Button>
            </div>
          </div>
          {membersOpen && (
            <div className="flex min-h-0 flex-col border-t bg-gray-100 md:border-l md:border-t-0">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">Team members</p>
                  <p className="text-xs text-muted-foreground">{picked.length} selected · {members.length} staff</p>
                </div>
                <button type="button" className="text-sm font-medium text-primary" onClick={() => setPicked(allPicked ? [] : members.map((person) => person.id))}>
                  {allPicked ? "Clear" : "Select all"}
                </button>
              </div>
              <div className="space-y-2 px-4 pb-3">
                <Input className="bg-white" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Name" />
                <div className="flex gap-2">
                  <Input className="bg-white" type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addMember(); } }} placeholder="email@adb.org" />
                  <Button type="button" variant="outline" className="shrink-0 gap-2 bg-white" onClick={addMember} disabled={adding}>
                    <UserPlus className="h-4 w-4" /> {adding ? "..." : "Add"}
                  </Button>
                </div>
              </div>
              <div className="max-h-[420px] space-y-0.5 overflow-y-auto px-3 pb-3">
                {members.map((person) => {
                  const selected = picked.includes(person.id);
                  return (
                    <label key={person.id} className={`flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 ${selected ? "bg-orange-50" : "hover:bg-white"}`}>
                      <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={selected} onChange={(event) => setPicked((current) => event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id))} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{person.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{person.email || "No email"}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="border-t bg-gray-100 p-3">
                <Button type="button" className="w-full gap-2 bg-orange-500 text-white hover:bg-orange-600" onClick={sendNotice} disabled={sending || picked.length === 0}>
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {picked.length > 0 ? `Send to ${picked.length}` : "Select members to send"}
                </Button>
              </div>
            </div>
          )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">{status}</Badge>
              <Badge variant="secondary">{details.category}</Badge>
              {details.nightStayKnown && <Badge variant="outline">{details.nightStay ? "Night stay" : "No night stay"}</Badge>}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-muted/40 p-3">
                <CalendarDays className="mb-2 h-4 w-4 text-primary" />
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Date</p>
                <p className="text-sm font-semibold">{when}</p>
                {details.timings && <p className="text-xs text-muted-foreground">{details.timings}</p>}
              </div>
              <div className="rounded-xl border bg-muted/40 p-3">
                <MapPin className="mb-2 h-4 w-4 text-primary" />
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Location</p>
                <p className="text-sm font-semibold">{event.location || "To be announced"}</p>
              </div>
              <div className="rounded-xl border bg-muted/40 p-3">
                <Clock3 className="mb-2 h-4 w-4 text-primary" />
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Travel</p>
                <p className="text-sm font-semibold">{details.departure ? `Leave ${details.departure}` : "Departure not set"}</p>
                <p className="text-xs text-muted-foreground">{details.arrival ? `Arrive ${details.arrival}` : "Arrival not set"}</p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-[1.3fr_0.7fr]">
              <div className="rounded-xl border p-4">
                <p className="text-sm font-semibold">About this event</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{details.overview || "No description yet."}</p>
              </div>
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-sm font-semibold">Organizer</p>
                <div className="mt-3 space-y-2 text-sm">
                  <p className="flex items-center gap-2"><UserRound className="h-4 w-4 text-primary" /> {details.organizer || "Not assigned"}</p>
                  {details.phone && <a href={`tel:${details.phone}`} className="flex items-center gap-2 text-primary hover:underline"><Phone className="h-4 w-4" /> {details.phone}</a>}
                  {details.nightStayKnown && <p className="flex items-center gap-2 text-muted-foreground"><BedDouble className="h-4 w-4" /> {details.nightStay ? "Overnight stay" : "Day event"}</p>}
                </div>
                {mapHref && (
                  <a href={mapHref} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline">
                    <Navigation className="h-4 w-4" /> Open map
                  </a>
                )}
              </div>
            </div>
            {canManage && <div className="flex justify-end"><Button className="gap-2" onClick={onStartEdit}>Manage Event</Button></div>}
          </div>
        )}
        </div>
        </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default CalendarEventModal;
