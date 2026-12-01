import { supabase } from "@/integrations/supabase/client";

/** Remove reminders whose scheduled time has already passed. */
export async function deletePastReminders() {
  const { error } = await supabase
    .from("reminders")
    .delete()
    .lt("reminder_date", new Date().toISOString());
  if (error) throw error;
}
