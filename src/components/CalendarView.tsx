import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, startOfMonth, startOfWeek } from "date-fns";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { getPortalRole, canAccessManager } from "@/pages/portalUtils";
import { toast } from "sonner";
import CalendarEventModal from "./CalendarEventModal";
import { applyEventSchedule, CANONICAL_EVENTS } from "./calendarUtils";
import { EVENT_COLOR_DEFAULT, EVENT_COLORS, headerInk, readThemeColor } from "@/lib/eventColors";
import {
  Loader2,
  Citrus,
  Moon,
  Gamepad2,
  Bus,
  Mountain,
  Trophy,
  Music,
  Footprints,
  Film,
  Heart,
  Gift,
  Sparkles,
  Plus,
  Trash2,
  Send,
} from "lucide-react";

const fallbackEvents = CANONICAL_EVENTS.map((event) => ({
  id: `fb-${event.key}`,
  title: event.title,
  event_date: event.event_date,
  month: event.month,
  event_number: event.event_number,
  location: event.location,
  description: null,
  created_at: "",
  updated_at: "",
}));

const MangoIcon = ({ className }: { className?: string; strokeWidth?: number }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M14.6 4.1c.7-.9 2-.9 2.6.1.5.8-.1 1.7-1 2.1 2.4.7 4.6 2.6 5.4 5.2 1.1 3.6-.4 7.2-3.5 8.8-3.3 1.7-7.4.7-9.6-2.3-2.3-3.1-2.4-7.4-.2-10.2 1.5-1.9 3.8-3 6.3-3.1-.4-.7-.2-1.5.4-1.9.1 0 .2.1.4.3-.3-.4-.2-.8-.8-.9z" />
    <path d="M13.4 3.4c1.5-1.3 3.2-.8 3.6.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const restrictedKeywords = ["available", "meeting", "traveling", "vew"];

export const eventTheme: Record<number, { icon: typeof Citrus; gradient: string; ring: string }> = {
  1: { icon: Citrus, gradient: "from-orange-400 to-orange-600", ring: "ring-orange-400/40" },
  2: { icon: Moon, gradient: "from-emerald-400 to-emerald-600", ring: "ring-emerald-400/40" },
  3: { icon: Gamepad2, gradient: "from-sky-400 to-sky-600", ring: "ring-sky-400/40" },
  4: { icon: Bus, gradient: "from-cyan-400 to-cyan-600", ring: "ring-cyan-400/40" },
  5: { icon: Mountain, gradient: "from-indigo-400 to-indigo-600", ring: "ring-indigo-400/40" },
   6: { icon: MangoIcon, gradient: "from-yellow-300 to-orange-500", ring: "ring-orange-400/40" },
  7: { icon: Trophy, gradient: "from-rose-400 to-rose-600", ring: "ring-rose-400/40" },
  8: { icon: Music, gradient: "from-violet-400 to-violet-600", ring: "ring-violet-400/40" },
  9: { icon: Footprints, gradient: "from-teal-400 to-teal-600", ring: "ring-teal-400/40" },
  10: { icon: Film, gradient: "from-blue-400 to-blue-600", ring: "ring-blue-400/40" },
};

export const eventPhoto = (event?: { title?: string | null; event_date?: string | null; event_number?: number | null; month?: string | null } | null, displayMonth?: string) => {
  const t = (event?.title || "").toLowerCase();
  const month = (event?.month || "").toLowerCase();
  const shown = (displayMonth || "").toLowerCase();
  const date = event?.event_date || "";
  if (t.includes("orange")) return "/events/orange-fest.jpg";
  if (t.includes("eid")) return "/events/eid.jpg";
  if (t.includes("mango")) return shown.startsWith("jul") ? "/events/mango2.jpg" : "/events/mango-fest.jpg";
  if (t.includes("retreat") || t.includes("hill")) {
    if (month.includes("july") || date.startsWith("2026-07") || event?.event_number === 5) return "/events/retreat-july.jpg";
    return "/events/retreat-june.jpg";
  }
  if (t.includes("fiesta") || t.includes("funfista")) return "/events/fun-fiesta.jpg";
  if (t.includes("fusion") || t.includes("cuisine") || t.includes("cultural")) return "/events/rabab.jpg";
  if (t.includes("music")) return "/events/rabab2.jpg";
  if (t.includes("gift") || t.includes("voucher")) return "/events/gift-vouchers.jpg";
  if (t.includes("sport")) return "/events/sports-day.jpg";
  return "";
};

export const eventPhotoPosition = (event?: { title?: string | null } | null) => {
  const t = (event?.title || "").toLowerCase();
  if (t.includes("gift") || t.includes("voucher")) return "left center";
  if (t.includes("sport")) return "center 72%";
  if (t.includes("eid")) return "center 40%";
  return "center";
};

export const themeForEvent = (event: { title?: string | null; event_number?: number | null }) => {
  const title = (event.title || "").toLowerCase();
  if (title.includes("orange")) return eventTheme[1];
  if (title.includes("eid")) return eventTheme[2];
  if (title.includes("fiesta") || title.includes("games")) return eventTheme[3];
  if (title.includes("retreat") || title.includes("hill")) return eventTheme[5];
  if (title.includes("mango")) return eventTheme[6];
  if (title.includes("music")) return eventTheme[8];
  if (title.includes("gift") || title.includes("voucher")) return { icon: Gift, gradient: "from-amber-400 to-yellow-500", ring: "ring-amber-400/40" };
  if (title.includes("sport")) return { icon: Trophy, gradient: "from-emerald-600 to-sky-800", ring: "ring-sky-400/40" };
  if (title.includes("support")) return { icon: Heart, gradient: "from-rose-400 to-rose-600", ring: "ring-rose-400/40" };
  return eventTheme[event.event_number as number] || { icon: Sparkles, gradient: "from-gray-400 to-gray-600", ring: "ring-gray-400/40" };
};

const CalendarView = () => {
  const { user } = useAuth();
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isManagerFormOpen, setIsManagerFormOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    category: "",
    description: "",
    location: "",
    location_link: "",
    organizer_name: "",
    organizer_phone: "",
    departure_time: "",
    arrival_time: "",
    is_night_stay: false,
    event_date: format(new Date(), "yyyy-MM-dd"),
    event_time: "",
    timings: "",
    theme_color: EVENT_COLOR_DEFAULT,
  });
  const [isEditing, setIsEditing] = useState(false);
  const [openNotify, setOpenNotify] = useState(false);
  const role = useMemo(() => getPortalRole(user?.email, (user as any)?.user_metadata?.role), [user]);
  const canManage = canAccessManager(role);

  const { data: events = fallbackEvents, isFetching } = useQuery({
    queryKey: ["events"],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("events").select("*").order("event_number").abortSignal(signal);
      if (error || !data?.length) return fallbackEvents;
      return applyEventSchedule((data ?? []).filter((e: any) => { const t = (e.title || "").trim().toLowerCase(); return !restrictedKeywords.some((k) => t.includes(k)); }));
    },
    initialData: fallbackEvents,
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    refetchOnWindowFocus: true,
  });

  const queryClient = useQueryClient();

  const deleteEvent = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("events").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["events"] }); toast.success("Event deleted"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateEvent = useMutation({
    mutationFn: async ({ id, ...data }: any) => {
      const { error } = await supabase.from("events").update(data).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["events"] }); toast.success("Event updated"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const visibleEvents = useMemo(() =>
    applyEventSchedule(events).sort((a, b) => {
      const aDate = a.event_date ? new Date(a.event_date).getTime() : 0;
      const bDate = b.event_date ? new Date(b.event_date).getTime() : 0;
      return aDate - bDate;
    }),
  [events]);

  const getFormValues = (event?: any) => {
    const description = typeof event?.description === "string" ? event.description : "";
    const parts = description.split(/\n\s*\n/).filter(Boolean);
    const readLine = (label: string) => {
      const match = parts.find((part: string) => part.toLowerCase().startsWith(label.toLowerCase()));
      return match ? match.slice(label.length).trim() : "";
    };
    const timings = readLine("Timings:") || event?.start_time || "";
    const nightStay = readLine("Night Stay:");
    const body = parts.filter((part: string) => !/^(Timings|Category|Location Link|Organizer Phone|Organizer|Departure Time|Arrival Time|Night Stay|Theme Color):/i.test(part)).join("\n\n");
    const savedColor = readLine("Theme Color:");

    return {
      title: event?.title || "",
      category: event?.category || readLine("Category:"),
      description: body,
      location: event?.location || "",
      location_link: event?.location_link || readLine("Location Link:"),
      organizer_name: event?.organizer_name || readLine("Organizer:"),
      organizer_phone: event?.organizer_phone || readLine("Organizer Phone:"),
      departure_time: event?.departure_time || readLine("Departure Time:"),
      arrival_time: event?.arrival_time || readLine("Arrival Time:") || event?.end_time || "",
      is_night_stay: event?.is_night_stay ?? /^yes$/i.test(nightStay),
      event_date: (event?.event_date || format(new Date(), "yyyy-MM-dd")).slice(0, 10),
      event_time: event?.event_time || "",
      timings,
      theme_color: /^#[0-9a-fA-F]{6}$/.test(savedColor) ? savedColor : EVENT_COLOR_DEFAULT,
    };
  };

  const handleOpenEvent = (event: any) => {
    setSelectedEvent(event);
    setForm(getFormValues(event));
    setIsEditing(false);
    setIsDetailsOpen(true);
  };

  const handleNotify = (event: any) => {
    setSelectedEvent(event);
    setForm(getFormValues(event));
    setIsEditing(true);
    setOpenNotify(true);
    setIsDetailsOpen(true);
  };

  const handleCreateEvent = async () => {
    if (!form.title || !form.event_date) return;
    const titleLower = form.title.trim().toLowerCase();
    if (restrictedKeywords.some((k) => titleLower.includes(k))) {
      toast.error(`"${form.title}" is a restricted title and cannot be used`);
      return;
    }
    const detailLines = [
      form.category ? `Category: ${form.category}` : "",
      form.timings ? `Timings: ${form.timings}` : "",
      form.location_link ? `Location Link: ${form.location_link}` : "",
      form.organizer_name ? `Organizer: ${form.organizer_name}` : "",
      form.organizer_phone ? `Organizer Phone: ${form.organizer_phone}` : "",
      form.departure_time ? `Departure Time: ${form.departure_time}` : "",
      form.arrival_time ? `Arrival Time: ${form.arrival_time}` : "",
      `Night Stay: ${form.is_night_stay ? "Yes" : "No"}`,
      `Theme Color: ${/^#[0-9a-fA-F]{6}$/.test(form.theme_color || "") ? form.theme_color : EVENT_COLOR_DEFAULT}`,
    ].filter(Boolean);
    const combinedDescription = [form.description, ...detailLines].filter(Boolean).join("\n\n");
    const eventDate = new Date(`${form.event_date}T12:00:00`);
    const payload: Record<string, string | number | null> = {
      title: form.title.trim(),
      description: combinedDescription || null,
      location: form.location || null,
      event_date: form.event_date,
      month: format(eventDate, "MMMM"),
      start_time: form.departure_time || form.timings || null,
      end_time: form.arrival_time || null,
    };
    const editing = Boolean(selectedEvent?.id && isEditing);
    if (!editing) payload.event_number = events.length + 1;
    const { data, error } = editing
      ? await supabase.from("events").update(payload).eq("id", selectedEvent.id).select("id")
      : await supabase.from("events").insert(payload).select("id");
    if (error || !data?.length) {
      toast.error(error?.message || "Could not update event");
      return;
    }
    toast.success(editing ? "Event updated" : "Event created");
    queryClient.invalidateQueries({ queryKey: ["events"] });
    setIsManagerFormOpen(false);
    setIsDetailsOpen(false);
    setIsEditing(false);
    setForm({
      title: "",
      category: "",
      description: "",
      location: "",
      location_link: "",
      organizer_name: "",
      organizer_phone: "",
      departure_time: "",
      arrival_time: "",
      is_night_stay: false,
      event_date: format(new Date(), "yyyy-MM-dd"),
      event_time: "",
      timings: "",
      theme_color: EVENT_COLOR_DEFAULT,
    });
  };

  const calendarYear = useMemo(() => {
    const years = visibleEvents.map((event) => String(event.event_date || "").slice(0, 4)).filter((year) => /^\d{4}$/.test(year));
    return Number(years.sort()[0] || new Date().getFullYear());
  }, [visibleEvents]);
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const weekdayLabels = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  return (
    <div className="space-y-3 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-foreground">{calendarYear} Calendar</h2>
          <p className="text-[11px] text-muted-foreground">Months with an event are highlighted. The bubble pulses on an upcoming event.</p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <Dialog open={isManagerFormOpen} onOpenChange={setIsManagerFormOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New</Button>
              </DialogTrigger>
                <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-1rem)] max-w-lg flex-col overflow-hidden [@media(max-height:860px)]:max-w-3xl">
                  <DialogHeader className="shrink-0"><DialogTitle>Create event</DialogTitle></DialogHeader>
                  <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto [@media(max-height:860px)]:grid-cols-2">
                    <Input placeholder="Event name" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                    {restrictedKeywords.some((k) => form.title.trim().toLowerCase().includes(k)) && (
                      <p className="text-[11px] text-destructive">This title is restricted</p>
                    )}
                    <Input placeholder="Category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                    <Textarea placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                    <Input placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
                    <Input type="date" value={form.event_date} onChange={(e) => setForm({ ...form, event_date: e.target.value })} />
                    <div className="[@media(max-height:860px)]:col-span-2">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Header color</p>
                      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
                        {EVENT_COLORS.map((color) => (
                          <button key={color} type="button" aria-label={color} onClick={() => setForm({ ...form, theme_color: color })} className={`h-6 w-6 shrink-0 rounded-full border border-black/10 ${String(form.theme_color).toLowerCase() === color.toLowerCase() ? "ring-2 ring-offset-2 ring-slate-900" : ""}`} style={{ backgroundColor: color }} />
                        ))}
                      </div>
                    </div>
                    <Button size="sm" className="w-full [@media(max-height:860px)]:col-span-2" onClick={handleCreateEvent} disabled={restrictedKeywords.some((k) => form.title.trim().toLowerCase().includes(k))}>Save event</Button>
                  </div>
                </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {isFetching && (
        <div className="flex items-center justify-center rounded-lg border bg-card/60 py-2 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin mr-1" />
          Refreshing…
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 12 }, (_, monthIndex) => {
          const monthDate = new Date(calendarYear, monthIndex, 1);
          const days = eachDayOfInterval({
            start: startOfWeek(startOfMonth(monthDate)),
            end: endOfWeek(endOfMonth(monthDate)),
          });
          const monthEvents = visibleEvents.filter((event) => String(event.event_date || "").slice(0, 7) === format(monthDate, "yyyy-MM"));
          const upcoming = monthEvents.filter((event) => String(event.event_date || "").slice(0, 10) >= todayKey);
          const lead = upcoming[0] || monthEvents[0];
          const theme = monthEvents.length ? themeForEvent(lead) : null;
          const accent = readThemeColor(lead);
          return (
            <section key={monthIndex} className={`relative rounded-xl border bg-card p-3 shadow-sm ${theme ? "border-transparent ring-2 ring-orange-200" : "border-border/60"}`}>
              <div className={`mb-2 flex items-center justify-between rounded-lg px-2 py-1.5 ${accent ? "" : theme ? `bg-gradient-to-r ${theme.gradient} text-white` : "bg-muted text-muted-foreground"}`} style={accent ? { backgroundColor: accent, color: headerInk(accent) } : undefined}>
                <p className="text-sm font-bold">{format(monthDate, "MMMM")}</p>
                {upcoming.length > 0 && (
                  <span className="relative flex h-5 min-w-5 items-center justify-center">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/80" />
                    <span className="relative flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-orange-600">{upcoming.length}</span>
                  </span>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground">
                {weekdayLabels.map((label) => <span key={label}>{label}</span>)}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {days.map((day) => {
                  const key = format(day, "yyyy-MM-dd");
                  const inMonth = isSameMonth(day, monthDate);
                  const hits = monthEvents.filter((event) => String(event.event_date || "").slice(0, 10) === key);
                  const soon = hits.some((event) => key >= todayKey);
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!hits.length}
                      onClick={() => hits[0] && handleOpenEvent(hits[0])}
                      className={`relative mx-auto flex h-7 w-7 items-center justify-center rounded-full text-[11px] ${
                        !inMonth ? "text-transparent" : hits.length ? `${accent ? "" : `bg-gradient-to-br ${theme?.gradient}`} font-bold text-white` : isToday(day) ? "font-bold text-orange-600 ring-1 ring-orange-400" : "text-foreground"
                      } ${hits.length ? "cursor-pointer" : "cursor-default"}`}
                      style={inMonth && hits.length && accent ? { backgroundColor: accent } : undefined}
                    >
                      {inMonth ? format(day, "d") : ""}
                      {soon && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-ping rounded-full bg-orange-500" />}
                    </button>
                  );
                })}
              </div>
              {monthEvents.length > 0 && (
                <div className="mt-2 space-y-1">
                  {monthEvents.map((event) => (
                    <div key={event.id} className="flex items-center gap-1">
                      <button type="button" onClick={() => handleOpenEvent(event)} className="min-w-0 flex-1 truncate text-left text-[11px] font-medium text-foreground hover:underline">
                        {format(new Date(`${String(event.event_date).slice(0, 10)}T12:00:00`), "d MMM")} · {event.title}
                      </button>
                      {canManage && (
                        <>
                          <button type="button" title="Send notification" onClick={() => handleNotify(event)} className="text-orange-600 hover:text-orange-700">
                            <Send className="h-3 w-3" />
                          </button>
                          <button type="button" title="Delete event" onClick={() => { if (confirm("Delete this event?")) deleteEvent.mutate(event.id); }} className="text-muted-foreground hover:text-destructive">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <CalendarEventModal
        event={selectedEvent}
        open={isDetailsOpen}
        onOpenChange={(next) => {
          setIsDetailsOpen(next);
          if (!next) setOpenNotify(false);
        }}
        canManage={canManage}
        isEditing={isEditing}
        openNotify={openNotify}
        form={form}
        onFormChange={setForm}
        onSave={handleCreateEvent}
        onStartEdit={() => {
          setIsEditing(true);
          setForm(getFormValues(selectedEvent));
        }}
        onCancelEdit={() => {
          setIsEditing(false);
          setForm(getFormValues(selectedEvent));
        }}
      />
    </div>
  );
};

export default CalendarView;
