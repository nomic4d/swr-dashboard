export type ReminderLead = 0 | 1 | 3 | 7;

export type ReminderSettings = {
  enabled: boolean;
  popup: boolean;
  leadDays: ReminderLead;
  time: string;
  mutedEventIds: string[];
  customTimes: Record<string, string>;
};

export const REMINDER_SETTINGS_EVENT = "swr-reminder-settings";

const LEADS: ReminderLead[] = [0, 1, 3, 7];

export const defaultReminderSettings = (): ReminderSettings => ({
  enabled: true,
  popup: true,
  leadDays: 1,
  time: "09:00",
  mutedEventIds: [],
  customTimes: {},
});

const storageKey = (userId?: string | null) => `swr-reminder-settings:${userId || "local"}`;

export function loadReminderSettings(userId?: string | null): ReminderSettings {
  const defaults = defaultReminderSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || "null");
    if (!raw || typeof raw !== "object") return defaults;
    const leadDays = LEADS.includes(raw.leadDays) ? raw.leadDays : defaults.leadDays;
    return {
      enabled: raw.enabled !== false,
      popup: raw.popup !== false,
      leadDays,
      time: typeof raw.time === "string" && /^\d{2}:\d{2}$/.test(raw.time) ? raw.time : defaults.time,
      mutedEventIds: Array.isArray(raw.mutedEventIds) ? raw.mutedEventIds.filter((id: unknown) => typeof id === "string") : [],
      customTimes: raw.customTimes && typeof raw.customTimes === "object" ? raw.customTimes : {},
    };
  } catch {
    return defaults;
  }
}

export function saveReminderSettings(userId: string | null | undefined, settings: ReminderSettings) {
  localStorage.setItem(storageKey(userId), JSON.stringify(settings));
  window.dispatchEvent(new Event(REMINDER_SETTINGS_EVENT));
}

export function toDatetimeLocal(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function reminderFireAt(eventDate: string, settings: ReminderSettings, eventId: string) {
  const custom = settings.customTimes[eventId];
  if (custom) {
    const parsed = new Date(custom);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const [hours, minutes] = settings.time.split(":").map((part) => Number(part));
  const when = new Date(`${eventDate.slice(0, 10)}T00:00:00`);
  when.setDate(when.getDate() - settings.leadDays);
  when.setHours(Number.isFinite(hours) ? hours : 9, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return when;
}

export function isEventReminderOn(settings: ReminderSettings, eventId: string) {
  return settings.enabled && !settings.mutedEventIds.includes(eventId);
}
