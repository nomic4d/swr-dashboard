import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Bell, CalendarClock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { applyEventSchedule } from "./calendarUtils";
import { restrictedKeywords } from "./CalendarView";
import {
  isEventReminderOn,
  loadReminderSettings,
  reminderFireAt,
  saveReminderSettings,
  toDatetimeLocal,
  type ReminderLead,
  type ReminderSettings,
} from "@/lib/reminderSettings";

const leadOptions: { value: ReminderLead; label: string }[] = [
  { value: 0, label: "On the event day" },
  { value: 1, label: "1 day before" },
  { value: 3, label: "3 days before" },
  { value: 7, label: "1 week before" },
];

const localToday = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const ReminderSettingsView = () => {
  const { user } = useAuth();
  const [settings, setSettings] = useState<ReminderSettings>(() => loadReminderSettings(user?.id));

  const { data: events = [] } = useQuery({
    queryKey: ["events"],
    queryFn: async () => {
      const { data, error } = await supabase.from("events").select("*").order("event_number");
      if (error) throw error;
      return data ?? [];
    },
  });

  const upcoming = useMemo(() => {
    const today = localToday();
    return applyEventSchedule(events)
      .filter((event) => {
        const title = (event.title || "").trim().toLowerCase();
        const date = String(event.event_date || "").slice(0, 10);
        return date >= today && !event.id.startsWith("schedule-") && !restrictedKeywords.some((keyword) => title.includes(keyword));
      })
      .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)));
  }, [events]);

  const update = (next: ReminderSettings) => {
    setSettings(next);
    saveReminderSettings(user?.id, next);
  };

  const setLead = (leadDays: ReminderLead) => update({ ...settings, leadDays, customTimes: {} });

  const toggleEvent = (eventId: string, on: boolean) => {
    const mutedEventIds = on
      ? settings.mutedEventIds.filter((id) => id !== eventId)
      : [...new Set([...settings.mutedEventIds, eventId])];
    update({ ...settings, mutedEventIds });
  };

  const setEventTime = (eventId: string, value: string) => {
    update({ ...settings, customTimes: { ...settings.customTimes, [eventId]: value } });
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h2 className="text-2xl font-light text-foreground/70">Reminder</h2>
        <p className="text-sm text-muted-foreground mt-1">Choose when you want to be reminded about upcoming events.</p>
      </div>

      <div className="glass-card rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-foreground">Reminders</p>
            <p className="text-sm text-muted-foreground">Turn your event reminders on or off.</p>
          </div>
          <Switch checked={settings.enabled} onCheckedChange={(enabled) => update({ ...settings, enabled })} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-medium text-foreground">Bottom notification</p>
            <p className="text-sm text-muted-foreground">Show a popup at the bottom when a reminder is active.</p>
          </div>
          <Switch checked={settings.popup} disabled={!settings.enabled} onCheckedChange={(popup) => update({ ...settings, popup })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-sm text-muted-foreground">Remind me</span>
            <select
              value={settings.leadDays}
              disabled={!settings.enabled}
              onChange={(event) => setLead(Number(event.target.value) as ReminderLead)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
            >
              {leadOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-sm text-muted-foreground">At</span>
            <Input
              type="time"
              value={settings.time}
              disabled={!settings.enabled}
              onChange={(event) => update({ ...settings, time: event.target.value || "09:00", customTimes: {} })}
            />
          </label>
        </div>
      </div>

      <div className="space-y-3">
        {upcoming.map((event) => {
          const date = String(event.event_date).slice(0, 10);
          const on = isEventReminderOn(settings, event.id);
          const fireAt = reminderFireAt(date, settings, event.id);
          return (
            <div key={event.id} className="glass-card rounded-xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-primary shrink-0" />
                    <h3 className="font-medium text-foreground truncate">{event.title}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">
                    Event on {format(new Date(`${date}T12:00:00`), "MMMM d, yyyy")}
                  </p>
                </div>
                <Switch checked={on} disabled={!settings.enabled} onCheckedChange={(checked) => toggleEvent(event.id, checked)} />
              </div>
              {settings.enabled && on && (
                <label className="mt-4 block space-y-1.5">
                  <span className="text-sm text-muted-foreground flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5" /> Your reminder
                  </span>
                  <Input
                    type="datetime-local"
                    value={settings.customTimes[event.id] || toDatetimeLocal(fireAt)}
                    onChange={(input) => setEventTime(event.id, input.target.value)}
                  />
                </label>
              )}
            </div>
          );
        })}
        {upcoming.length === 0 && (
          <div className="glass-card rounded-xl py-16 text-center text-muted-foreground">
            <Bell className="h-12 w-12 mx-auto mb-3 opacity-30" />
            <p>No upcoming events to remind you about.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReminderSettingsView;
