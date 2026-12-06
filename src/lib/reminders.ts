import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { restrictedKeywords } from "@/components/CalendarView";
import { calendarDateForEvent } from "@/components/calendarUtils";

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

const INTERNAL_EVENT_TITLES = ["campaign contribution notes", "campaign amount overrides meeting"];

const isHiddenEvent = (title: string, eventDate?: string | null) => {
  const normalized = title.trim().toLowerCase();
  if (INTERNAL_EVENT_TITLES.includes(normalized)) return true;
  if (String(eventDate || "").startsWith("2099")) return true;
  return restrictedKeywords.some((keyword) => normalized.includes(keyword));
};

const reminderMoment = (eventDate: string) => {
  const eventAt = new Date(`${eventDate}T09:00:00`);
  const dayBefore = new Date(eventAt);
  dayBefore.setDate(dayBefore.getDate() - 1);
  return dayBefore.getTime() > Date.now() ? dayBefore : eventAt;
};

/** Drop reminders that are not on the SWR calendar, and keep one reminder per upcoming calendar date. */
export async function syncUpcomingReminders() {
  const today = localToday();
  const { data: events, error } = await supabase.from("events").select("id, title, event_date, month, event_number");
  if (error) throw error;

  const calendarEvents = (events ?? []).flatMap((event) => {
    if (isHiddenEvent(event.title || "", event.event_date)) return [];
    const date = calendarDateForEvent(event);
    return date ? [{ ...event, calendarDate: date }] : [];
  });
  const allowedIds = new Set(calendarEvents.map((event) => event.id));

  const { data: existing, error: existingError } = await supabase.from("reminders").select("id, event_id, message, reminder_date");
  if (existingError) throw existingError;

  const dropIds = (existing ?? [])
    .filter((reminder) => {
      if (!reminder.event_id || !allowedIds.has(reminder.event_id)) return true;
      const event = calendarEvents.find((item) => item.id === reminder.event_id);
      return !event || event.calendarDate < today;
    })
    .map((reminder) => reminder.id);
  if (dropIds.length > 0) {
    const { error: deleteError } = await supabase.from("reminders").delete().in("id", dropIds);
    if (deleteError) throw deleteError;
  }

  const kept = new Map((existing ?? []).filter((reminder) => !dropIds.includes(reminder.id)).map((reminder) => [reminder.event_id, reminder]));
  for (const event of calendarEvents) {
    if (event.calendarDate < today) continue;
    const message = `Reminder: ${event.title} is on ${format(new Date(`${event.calendarDate}T12:00:00`), "MMMM d, yyyy")}. Please confirm your attendance.`;
    const reminderDate = reminderMoment(event.calendarDate).toISOString();
    const current = kept.get(event.id);
    if (!current) {
      const { error: insertError } = await supabase.from("reminders").insert({
        event_id: event.id,
        message,
        reminder_date: reminderDate,
        status: "pending",
      });
      if (insertError) throw insertError;
      continue;
    }
    if (current.message !== message || String(current.reminder_date).slice(0, 16) !== reminderDate.slice(0, 16)) {
      const { error: updateError } = await supabase.from("reminders").update({ message, reminder_date: reminderDate }).eq("id", current.id);
      if (updateError) throw updateError;
    }
  }
}

export async function loadUpcomingReminders(pendingOnly = false) {
  await syncUpcomingReminders();
  let query = supabase
    .from("reminders")
    .select("*, events!inner(title, month, event_date, event_number)")
    .order("reminder_date", { ascending: true });
  if (pendingOnly) query = query.eq("status", "pending");
  const { data, error } = await query;
  if (error) throw error;
  const dismissed = dismissedReminderIds();
  return (data ?? []).filter((reminder) => {
    const event = reminder.events as { title?: string | null; event_date?: string | null; month?: string | null; event_number?: number | null } | null;
    const calendarDate = event ? calendarDateForEvent(event) : null;
    return !dismissed.has(reminder.id) && !isHiddenEvent(event?.title || "", event?.event_date) && Boolean(calendarDate) && calendarDate! >= localToday();
  });
}
