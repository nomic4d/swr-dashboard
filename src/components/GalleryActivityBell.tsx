import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent } from "@/components/ui/dialog";

const niceName = (value: string) => value.trim().replace(/\b\w/g, (letter) => letter.toUpperCase());

const plainText = (value: string) => value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

type ActivityRow = {
  key: string;
  name: string;
  avatar: string;
  detail: string;
  image: string;
};

const GalleryActivityBell = () => {
  const { user } = useAuth();
  const [preview, setPreview] = useState<ActivityRow | null>(null);
  const { data: likes = [] } = useQuery({
    queryKey: ["gallery-activity-likes"],
    queryFn: async () => {
      const { data } = await supabase.from("media_likes").select("user_id, media_id").limit(200);
      return data ?? [];
    },
  });
  const { data: comments = [] } = useQuery({
    queryKey: ["gallery-activity-comments"],
    queryFn: async () => {
      const { data } = await supabase.from("media_comments").select("user_id, user_email, media_id, content").limit(200);
      return data ?? [];
    },
  });
  const { data: profiles = [] } = useQuery({
    queryKey: ["profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, full_name, avatar_url, email");
      return data ?? [];
    },
  });
  const { data: staff = [] } = useQuery({
    queryKey: ["staff-names"],
    queryFn: async () => {
      const { data } = await supabase.from("staff").select("name, email");
      return data ?? [];
    },
  });
  const { data: media = [] } = useQuery({
    queryKey: ["event_media"],
    queryFn: async () => {
      const { data } = await supabase.from("event_media").select("id, media_url, thumbnail_url, media_type");
      return data ?? [];
    },
  });

  const rows = useMemo(() => {
    const profileById = new Map(profiles.map((row: any) => [row.id, row]));
    const staffByEmail = new Map(
      staff.filter((row: any) => row.email).map((row: any) => [String(row.email).toLowerCase(), row.name]),
    );
    const mediaById = new Map(media.map((row: any) => [row.id, row]));
    const pictureFor = (mediaId?: string | null) => {
      const item = mediaId ? mediaById.get(mediaId) : null;
      if (!item) return "";
      return item.media_type === "video" ? (item.thumbnail_url || "") : (item.media_url || item.thumbnail_url || "");
    };
    const personFor = (userId?: string | null, email?: string | null) => {
      const profile = userId ? profileById.get(userId) : profiles.find((row: any) => email && row.email && String(row.email).toLowerCase() === String(email).toLowerCase());
      const mail = String(email || profile?.email || "").toLowerCase();
      const name = niceName(String(staffByEmail.get(mail) || profile?.full_name || ""));
      return { name, avatar: profile?.avatar_url || "" };
    };
    const byUser = new Map<string, ActivityRow>();
    const add = (userId: string | null | undefined, email: string | null | undefined, detail: string, mediaId?: string | null) => {
      if (userId && userId === user?.id) return;
      const person = personFor(userId, email);
      if (!person.name) return;
      const key = person.name.toLowerCase();
      const current = byUser.get(key);
      const image = pictureFor(mediaId) || current?.image || "";
      if (current && current.detail.startsWith("Commented")) return;
      byUser.set(key, { key, name: person.name, avatar: person.avatar, detail, image });
    };
    likes.forEach((row: any) => add(row.user_id, null, "Liked a photo", row.media_id));
    comments.forEach((row: any) => {
      const text = plainText(String(row.content || ""));
      const detail = text ? `Commented: ${text}` : "Commented on a photo";
      add(row.user_id, row.user_email, detail, row.media_id);
    });
    return [...byUser.values()];
  }, [likes, comments, profiles, staff, media, user?.id]);

  return (
    <>
      <span className="group relative inline-flex">
        <button type="button" className="relative rounded-md p-1 text-primary hover:bg-primary/10" aria-label="Gallery activity">
          <Bell className="h-4 w-4" />
          {rows.length > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-600 px-0.5 text-[8px] font-bold leading-none text-white">
              {rows.length > 9 ? "9+" : rows.length}
            </span>
          )}
        </button>
        <span className="absolute left-0 top-full z-50 mt-1 hidden max-h-80 w-80 overflow-y-auto rounded-lg border bg-popover p-2 shadow-md group-hover:block">
          {rows.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No picture activity yet</p>
          ) : rows.map((row) => (
            <span key={row.key} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-muted/60">
              <Avatar className="h-8 w-8">
                <AvatarImage src={row.avatar} />
                <AvatarFallback className="bg-sky-100 text-[11px] font-semibold text-sky-800">{row.name.slice(0, 1)}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-foreground">{row.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{row.detail}</span>
              </span>
              <button
                type="button"
                className="shrink-0 rounded-full bg-sky-100 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-200"
                onClick={() => setPreview(row)}
              >
                See
              </button>
            </span>
          ))}
        </span>
      </span>
      <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        <DialogContent className="max-w-lg">
          <div className="flex items-center gap-3">
            <Avatar className="h-9 w-9">
              <AvatarImage src={preview?.avatar} />
              <AvatarFallback className="bg-sky-100 text-xs font-semibold text-sky-800">{preview?.name.slice(0, 1)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{preview?.name}</p>
              <p className="truncate text-xs text-muted-foreground">{preview?.detail}</p>
            </div>
          </div>
          {preview?.image ? (
            <img src={preview.image} alt="" className="mt-3 max-h-[360px] w-full rounded-md object-cover" />
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">This photo is no longer in the gallery.</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default GalleryActivityBell;
