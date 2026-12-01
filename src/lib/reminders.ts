import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { restrictedKeywords } from "@/components/CalendarView";

const DISMISSED_KEY = "swr-dismissed-reminders";

export function dismissedReminderIds() {
  try {
    const stored = JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]");
    return new Set<string>(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set<string>();
  }
}

export function dismissReminder(id: string) {
  const ids = dismissedReminderIds();
  ids.add(id);
  localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids]));
}

const localToday = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const isHiddenEvent = (title: string) => {
  const normalized = title.trim().toLowerCase();
  return restrictedKeywords.some((keyword) => normalized.includes(keyword));
};

const reminderMoment = (eventDate: string) => {
  const eventAt = new Date(`${eventDate}T09:00:00`);
  const dayBefore = new Date(eventAt);
  dayBefore.setDate(dayBefore.getDate() - 1);
  return dayBefore.getTime() > Date.now() ? dayBefore : eventAt;
};

/** Drop reminders for events that already happened, and create one for each upcoming event. */
export async function syncUpcomingReminders() {
  const today = localToday();
  const { data: events, error } = await supabase.from("events").select("id, title, event_date");
  if (error) throw error;

  const pastIds = (events ?? [])
    .filter((event) => event.event_date && event.event_date < today)
    .map((event) => event.id);
  if (pastIds.length > 0) {
    const { error: deleteError } = await supabase.from("reminders").delete().in("event_id", pastIds);
    if (deleteError) throw deleteError;
  }

  const upcoming = (events ?? []).filter(
    (event) => event.event_date && event.event_date >= today && !isHiddenEvent(event.title || ""),
  );
  const { data: existing, error: existingError } = await supabase.from("reminders").select("event_id");
  if (existingError) throw existingError;
  const covered = new Set((existing ?? []).map((reminder) => reminder.event_id));
  const missing = upcoming.filter((event) => !covered.has(event.id));
  if (missing.length === 0) return;

  const rows = missing.map((event) => ({
    event_id: event.id,
    message: `Reminder: ${event.title} is on ${format(new Date(`${event.event_date}T12:00:00`), "MMMM d, yyyy")}. Please confirm your attendance.`,
    reminder_date: reminderMoment(event.event_date as string).toISOString(),
    status: "pending" as const,
  }));
  const { error: insertError } = await supabase.from("reminders").insert(rows);
  if (insertError) throw insertError;
}

export async function loadUpcomingReminders(pendingOnly = false) {
  await syncUpcomingReminders();
  let query = supabase
    .from("reminders")
    .select("*, events!inner(title, month, event_date)")
    .gte("events.event_date", localToday())
    .order("reminder_date", { ascending: true });
  if (pendingOnly) query = query.eq("status", "pending");
  const { data, error } = await query;
  if (error) throw error;
  const dismissed = dismissedReminderIds();
  return (data ?? []).filter((reminder) => {
    const event = reminder.events as { title?: string | null } | null;
    return !dismissed.has(reminder.id) && !isHiddenEvent(event?.title || "");
  });
}
