import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { dismissReminder, loadUpcomingReminders } from "@/lib/reminders";
import { isEventReminderOn, loadReminderSettings, REMINDER_SETTINGS_EVENT, type ReminderSettings } from "@/lib/reminderSettings";
import { useAuth } from "@/hooks/useAuth";
import { Bell, X } from "lucide-react";
import { toast } from "sonner";
import { format, isSameDay } from "date-fns";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const NotificationBell = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [toasted, setToasted] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<ReminderSettings>(() => loadReminderSettings(user?.id));

  useEffect(() => {
    setSettings(loadReminderSettings(user?.id));
    const sync = () => setSettings(loadReminderSettings(user?.id));
    window.addEventListener(REMINDER_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(REMINDER_SETTINGS_EVENT, sync);
  }, [user?.id]);

  const { data: reminders = [] } = useQuery({
    queryKey: ["reminders"],
    queryFn: () => loadUpcomingReminders(true),
    refetchInterval: 30000, // check every 30s
  });

  const upcomingReminders = reminders.filter((reminder) => isEventReminderOn(settings, reminder.event_id));
  const activeCount = upcomingReminders.length;

  const handleDismiss = (id: string) => {
    dismissReminder(id);
    toast.dismiss(id);
    queryClient.invalidateQueries({ queryKey: ["reminders"] });
  };

  useEffect(() => {
    reminders.forEach((reminder) => {
      const visible = settings.popup && isEventReminderOn(settings, reminder.event_id);
      if (!visible) {
        toast.dismiss(reminder.id);
        return;
      }
      if (toasted.has(reminder.id)) return;
      const event = reminder.events as { title: string; month: string; event_date: string | null } | null;
      toast.warning(`🔔 Reminder: ${event?.title || "Event"}`, {
        id: reminder.id,
        description: reminder.message,
        duration: 10000,
        position: "bottom-center",
      });
      setToasted((prev) => new Set(prev).add(reminder.id));
    });
  }, [reminders, toasted, settings]);

  const isTodayReminder = (reminder: { reminder_date: string; events?: { event_date?: string | null } | null }) => {
    const now = new Date();
    const eventDate = reminder.events?.event_date;
    if (eventDate && isSameDay(new Date(`${String(eventDate).slice(0, 10)}T12:00:00`), now)) return true;
    return isSameDay(new Date(reminder.reminder_date), now);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="relative p-2 rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-all">
          <Bell className="h-5 w-5" />
          {activeCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground animate-pulse">
              {activeCount > 9 ? "9+" : activeCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 p-0 border-border bg-popover"
        side="right"
        align="start"
        sideOffset={8}
      >
        <div className="p-3 border-b border-border">
          <h4 className="font-semibold text-sm text-foreground">Notifications</h4>
          <p className="text-xs text-muted-foreground">{activeCount} active reminder{activeCount !== 1 ? "s" : ""}</p>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {upcomingReminders.length > 0 && (
            <div>
              <p className="px-3 pt-2 pb-1 text-[10px] uppercase font-semibold text-info tracking-wider">
                🔵 Upcoming
              </p>
              {upcomingReminders.map((r) => {
                const event = r.events as { title: string; month: string; event_date: string | null } | null;
                const today = isTodayReminder(r);
                return (
                  <div key={r.id} className={cn("px-3 py-2 border-b border-border/50", today ? "bg-pink-400 text-white" : "hover:bg-muted/50")}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className={cn("text-sm font-medium truncate", today ? "text-white" : "text-foreground")}>{event?.title}</p>
                        <p className={cn("text-xs mt-0.5 line-clamp-2", today ? "text-white/90" : "text-muted-foreground")}>{r.message}</p>
                        <p className={cn("text-[10px] mt-1 font-semibold", today ? "text-white" : "text-muted-foreground")}>
                          {today ? "TODAY" : format(new Date(r.reminder_date), "MMM d, p")}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Close reminder"
                        onClick={() => handleDismiss(r.id)}
                        className={cn("shrink-0 rounded-full p-1", today ? "text-white hover:bg-white/20" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {activeCount === 0 && (
            <div className="py-8 text-center text-muted-foreground">
              <Bell className="h-8 w-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">All caught up!</p>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default NotificationBell;
