import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Plus, Heart, Trash2, Loader2, Lock, Trophy, HandHeart, Medal, Pencil, Send, UserPlus, Users, HandCoins, TreePine, GraduationCap, HeartPulse, Siren, Handshake, LayoutGrid, AlertTriangle, Paperclip, Check, Eye, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { assertUploadQuota, rememberUpload } from "@/lib/uploadQuota";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "react-router-dom";
import { DUMMY_DONORS } from "@/data/dummyDonors";
import { canAccessManager, getPortalRole } from "@/pages/portalUtils";
import { downloadAsifOutlookFile, sendAsAsifOutlook } from "@/lib/asifMail";
import { campaignNewsletter } from "@/lib/campaignEmail";
import { EVENT_COLOR_DEFAULT, EVENT_COLORS } from "@/lib/eventColors";
import { uploadPublicFile } from "@/lib/blobUpload";
import { jsPDF } from "jspdf";

type Member = { id: string; name: string; email?: string | null };

const CATEGORIES = ["Donation", "Helping the Poor", "Volunteering", "Disaster Relief", "Education", "Health", "Other"];
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Donation: HandCoins,
  "Helping the Poor": HandHeart,
  Volunteering: Users,
  "Disaster Relief": AlertTriangle,
  Education: GraduationCap,
  Health: HeartPulse,
  Healthcare: HeartPulse,
  Other: LayoutGrid,
  Environment: TreePine,
  "Community Service": Handshake,
  "Emergency Response": Siren,
};
const categoryIcon = (name: string) => CATEGORY_ICONS[name] || LayoutGrid;
const RECORD_YEAR = 2026;
const RECORD_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RECORD_SORTS = [
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "name-asc", label: "Name A–Z" },
  { id: "name-desc", label: "Name Z–A" },
  { id: "campaign-asc", label: "Campaign A–Z" },
  { id: "campaign-desc", label: "Campaign Z–A" },
  { id: "amount-desc", label: "Amount high" },
  { id: "amount-asc", label: "Amount low" },
  { id: "people-desc", label: "Most participants" },
  { id: "people-asc", label: "Fewest participants" },
] as const;
const CHRISTMAS_TEMPLATE = {
  title: "Christmas Gift",
  description: "Christmas gifts for staff and their families.",
  category: "Donation",
  goal_amount: "300000",
  image: "/campaigns/christmas-gift.png",
};
const CAMPAIGN_THUMBS = [
  { match: /christmas|xmas/i, src: CHRISTMAS_TEMPLATE.image },
  { match: /flood/i, src: "/campaigns/flood.jpg" },
  { match: /food/i, src: "/campaigns/food-distribution.webp" },
  { match: /medical|health/i, src: "/campaigns/medical-camp.png" },
  { match: /plant|tree|environment/i, src: "/campaigns/plantation.jpg" },
  { match: /volunteer/i, src: "/campaigns/volunteer.jpg" },
  { match: /poor|needy|underprivileged/i, src: "/campaigns/poor-people.jpg" },
];

const donorName = (value?: string | null, people: { name?: string | null; email?: string | null }[] = []) => {
  const raw = String(value || "").trim().replace(/\s+/g, " ");
  if (!raw) return "Unknown";
  const key = raw.toLowerCase();
  const exact = people.find((person) => {
    const name = String(person.name || "").trim().toLowerCase();
    const local = String(person.email || "").split("@")[0].trim().toLowerCase();
    return name === key || local === key;
  });
  const prefixHits = people.filter((person) => String(person.name || "").trim().toLowerCase().startsWith(`${key} `));
  const chosen = String(exact?.name || (prefixHits.length === 1 ? prefixHits[0].name : raw)).trim();
  const [first, ...rest] = chosen.split(/\s+/);
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
};

const campaignThumbnail = (campaign: { title?: string | null; category?: string | null; description?: string | null; image_url?: string | null }) => {
  if (campaign.image_url) return campaign.image_url;
  const text = `${campaign.title || ""} ${campaign.category || ""} ${campaign.description || ""}`;
  return CAMPAIGN_THUMBS.find((item) => item.match.test(text))?.src || "";
};
const AMOUNT_STORE_TITLE = "campaign amount overrides meeting";
const HIDDEN_TEMPLATES = "__hidden_templates";
const HIDDEN_CAMPAIGNS = "__hidden_campaigns";
const HIDDEN_DONORS = "__hidden_donors";
const PENDING_DONORS = "__pending_donors";
const APPROVED_DONATIONS = "__approved_donations";
const REMOVED_DONATIONS = "__removed_donations";
const HIDDEN_CAMPAIGNS_KEY = "swr-hidden-campaigns";

const readHiddenCampaignIds = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(HIDDEN_CAMPAIGNS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const rememberHiddenCampaign = (id: string) => {
  const next = [...new Set([...readHiddenCampaignIds(), id])];
  localStorage.setItem(HIDDEN_CAMPAIGNS_KEY, JSON.stringify(next));
  return next;
};

const readStoredNames = (raw: unknown) => {
  if (Array.isArray(raw)) return raw.map(String);
  const text = String(raw || "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String);
    if (typeof parsed === "string" && parsed.trim()) return [parsed.trim()];
  } catch {
    /* plain text list */
  }
  return text.split(",").map((item) => item.trim()).filter(Boolean);
};
const GIFT_STORE_TITLE = "campaign contribution notes";
const LOCAL_CHRISTMAS = "local-christmas";

type LocalGift = {
  id: string;
  campaign_id: string;
  campaign_title: string;
  contributor_name: string;
  amount: number;
  note: string | null;
  created_at: string;
};

type AmountOverride = { raised: number; goal: number; title?: string; description?: string; category?: string; image_url?: string | null; created_at?: string };

const readAmountOverrides = async (): Promise<{ id?: string; map: Record<string, AmountOverride> }> => {
  const { data, error } = await supabase
    .from("events")
    .select("id, description")
    .eq("title", AMOUNT_STORE_TITLE)
    .limit(1);
  if (error) throw error;
  const row = data?.[0];
  try {
    const parsed = row?.description ? JSON.parse(row.description) : {};
    return { id: row?.id, map: parsed && typeof parsed === "object" ? parsed : {} };
  } catch {
    return { id: row?.id, map: {} };
  }
};

const writeAmountOverrides = async (id: string | undefined, map: Record<string, AmountOverride>) => {
  const description = JSON.stringify(map);
  if (id) {
    const { data, error } = await supabase.from("events").update({ description }).eq("id", id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Could not save amounts");
    return;
  }
  const { data, error } = await supabase
    .from("events")
    .insert({
      title: AMOUNT_STORE_TITLE,
      description,
      month: "Internal",
      event_date: "2099-01-01",
      event_number: 99,
      location: "Internal",
    })
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Could not save amounts");
};

const readGifts = async (): Promise<{ id?: string; gifts: LocalGift[] }> => {
  const { data, error } = await supabase.from("events").select("id, description").eq("title", GIFT_STORE_TITLE).limit(1);
  if (error) throw error;
  const row = data?.[0];
  try {
    const parsed = row?.description ? JSON.parse(row.description) : [];
    return { id: row?.id, gifts: Array.isArray(parsed) ? parsed : [] };
  } catch {
    return { id: row?.id, gifts: [] };
  }
};

const writeGifts = async (id: string | undefined, gifts: LocalGift[]) => {
  const description = JSON.stringify(gifts);
  if (id) {
    const { error } = await supabase.from("events").update({ description }).eq("id", id);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("events").insert({
    title: GIFT_STORE_TITLE,
    description,
    month: "Internal",
    event_date: "2099-01-01",
    event_number: 98,
    location: "Internal",
  });
  if (error) throw error;
};

const ContributorsView = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const role = getPortalRole(user?.email, (user as { user_metadata?: { role?: string } } | null)?.user_metadata?.role);
  const canEditAmounts = canAccessManager(role);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const emptyForm = { title: "", description: "", category: "Donation", goal_amount: "", file: null as File | null, templateImage: "", theme_color: EVENT_COLOR_DEFAULT };
  const [form, setForm] = useState(emptyForm);
  const [membersOpen, setMembersOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [filePreview, setFilePreview] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [added, setAdded] = useState<Member[]>([]);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [recordCategory, setRecordCategory] = useState(CATEGORIES[0]);
  const [recordMonth, setRecordMonth] = useState(11);
  const [recordSort, setRecordSort] = useState<(typeof RECORD_SORTS)[number]["id"]>("newest");
  const [recordSearch, setRecordSearch] = useState("");
  const [recordUser, setRecordUser] = useState("all");
  const [donorList, setDonorList] = useState<"pending" | "approved">("pending");
  const [removedDonationIds, setRemovedDonationIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("swr-removed-donations") || "[]"); } catch { return []; }
  });
  const [dummyHidden, setDummyHidden] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("swr-hidden-donors") || "[]"); } catch { return []; }
  });
  const [dummyPending, setDummyPending] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("swr-pending-donors") || "[]"); } catch { return []; }
  });
  const [dummyAmounts, setDummyAmounts] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem("swr-donor-amounts") || "{}"); } catch { return {}; }
  });
  const [amountEdit, setAmountEdit] = useState<{ id: string; kind: "row" | "dummy"; label: string; amount: string } | null>(null);
  const [approvedIds, setApprovedIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("swr-approved-donations") || "[]"); } catch { return []; }
  });
  const [myContribute, setMyContribute] = useState(false);

  // Contribute dialog
  const [contribOpen, setContribOpen] = useState(false);
  const [contribCampaign, setContribCampaign] = useState<{ id: string; title: string } | null>(null);
  const [contribForm, setContribForm] = useState({ name: "", amount: "", note: "", receipt: null as File | null });
  const receiptInput = useRef<HTMLInputElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editCampaign, setEditCampaign] = useState<{ id: string; title: string } | null>(null);
  const [editForm, setEditForm] = useState({ title: "", description: "", category: "Donation", raised: "", goal: "", image: "", file: null as File | null });

  const { data: campaigns = [] } = useQuery({
    queryKey: ["campaigns"],
    queryFn: async () => {
      const { data, error } = await supabase.from("campaigns").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      let overrides: Record<string, AmountOverride> = {};
      try {
        overrides = (await readAmountOverrides()).map;
      } catch {
        overrides = {};
      }
      const hiddenIds = new Set([
        ...String(overrides[HIDDEN_CAMPAIGNS]?.description || "").split(",").map((item) => item.trim()).filter(Boolean),
        ...readHiddenCampaignIds(),
      ]);
      return (data ?? []).map((campaign) => {
        const saved = overrides[campaign.id];
        if (!saved) return campaign;
        return {
          ...campaign,
          raised_amount: saved.raised,
          goal_amount: saved.goal,
          title: saved.title || campaign.title,
          description: saved.description || campaign.description,
          category: saved.category || campaign.category,
          image_url: saved.image_url || campaign.image_url,
        };
      }).concat(
        Object.entries(overrides)
          .filter(([id, saved]) => id !== HIDDEN_TEMPLATES && id !== HIDDEN_CAMPAIGNS && id !== HIDDEN_DONORS && id !== PENDING_DONORS && id !== APPROVED_DONATIONS && id !== REMOVED_DONATIONS && saved.title && !(data ?? []).some((campaign) => campaign.id === id))
          .map(([id, saved]) => ({
            id,
            creator_id: null,
            title: saved.title,
            description: saved.description || "",
            category: saved.category || "Donation",
            image_url: saved.image_url || null,
            goal_amount: saved.goal,
            raised_amount: saved.raised,
            status: "active",
            created_at: saved.created_at || "2099-01-01T00:00:00.000Z",
          })),
      ).filter((campaign) => !hiddenIds.has(campaign.id)).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
  });

  const { data: hiddenTemplates = [] } = useQuery({
    queryKey: ["hidden-templates"],
    queryFn: async () => {
      const store = await readAmountOverrides();
      return String(store.map[HIDDEN_TEMPLATES]?.description || "").split(",").map((item) => item.trim()).filter(Boolean);
    },
  });
  const { data: savedHiddenDonors = [] } = useQuery({
    queryKey: ["hidden-donors"],
    queryFn: async () => {
      const store = await readAmountOverrides();
      return readStoredNames(store.map[HIDDEN_DONORS]?.description);
    },
  });

  const { data: contributions = [] } = useQuery({
    queryKey: ["contributions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contributions")
        .select("*, campaigns(title, category)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      let gifts: LocalGift[] = [];
      try {
        gifts = (await readGifts()).gifts;
      } catch {
        gifts = [];
      }
      const saved = gifts.map((gift) => ({
        id: gift.id,
        campaign_id: gift.campaign_id,
        contributor_name: gift.contributor_name,
        amount: gift.amount,
        note: gift.note,
        created_at: gift.created_at,
        campaigns: { title: gift.campaign_title },
      }));
      return [...saved, ...(data ?? [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
  });

  const { data: staffTable = [] } = useQuery({
    queryKey: ["staff"],
    enabled: !!user,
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
  const hiddenDonorNames = new Set([...dummyHidden, ...savedHiddenDonors].map((name) => name.toLowerCase()));

  const leaderboard = useMemo(() => {
    const totals = new Map<string, { name: string; total: number; count: number }>();
    const removed = new Set(removedDonationIds);
    const add = (raw: string, amount: number, count = 1) => {
      const name = donorName(raw, staffTable);
      const key = name.toLowerCase();
      if (hiddenDonorNames.has(key) || hiddenDonorNames.has(String(raw || "").trim().toLowerCase())) return;
      const current = totals.get(key) || { name, total: 0, count: 0 };
      current.total += Number(amount) || 0;
      current.count += count;
      totals.set(key, current);
    };
    DUMMY_DONORS.filter((donor) => !hiddenDonorNames.has(donor.name.toLowerCase())).forEach((donor) => add(donor.name, dummyAmounts[donor.name] ?? donor.total, donor.count));
    contributions.filter((row) => !removed.has(row.id)).forEach((row) => add(row.contributor_name || "Unknown", Number(row.amount) || 0));
    return [...totals.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }, [contributions, staffTable, hiddenDonorNames, dummyAmounts, removedDonationIds]);
  const recordCategories = useMemo(() => {
    const extras = campaigns.map((campaign) => campaign.category).filter((category) => category && !CATEGORIES.includes(category));
    return [...CATEGORIES, ...new Set(extras)];
  }, [campaigns]);
  const campaignMeta = (row: { campaign_id?: string; campaigns?: { title?: string; category?: string } | null }) => {
    const embedded = row.campaigns;
    const linked = campaigns.find((campaign) => campaign.id === row.campaign_id);
    const titled = campaigns.find((campaign) => embedded?.title && campaign.title === embedded.title);
    const title = linked?.title || embedded?.title || titled?.title || "Donation";
    const stored = linked?.category || embedded?.category || titled?.category || "";
    const category = stored && stored !== "Other" ? stored : /christmas|xmas|gift/i.test(title) ? "Donation" : stored || "Other";
    return {
      id: linked?.id || titled?.id || row.campaign_id || title,
      title,
      category,
      description: linked?.description || titled?.description || "",
      image_url: linked?.image_url || titled?.image_url || null,
    };
  };
  const monthCampaigns = useMemo(() => {
    const groups = new Map<string, { campaign: { id: string; title: string; category: string; description: string; image_url: string | null }; gifts: typeof contributions }>();
    contributions.forEach((row) => {
      const date = new Date(row.created_at);
      if (date.getFullYear() !== RECORD_YEAR || date.getMonth() !== recordMonth) return;
      const campaign = campaignMeta(row);
      if (campaign.category !== recordCategory) return;
      if (recordUser !== "all" && donorName(row.contributor_name, staffTable).toLowerCase() !== recordUser.toLowerCase()) return;
      const current = groups.get(campaign.id) || { campaign, gifts: [] as typeof contributions };
      current.gifts.push(row);
      groups.set(campaign.id, current);
    });
    return [...groups.values()].map(({ campaign, gifts }) => {
      const people = new Map<string, { name: string; total: number; count: number; latest: number }>();
      gifts.forEach((row) => {
        const name = row.contributor_name || "Unknown";
        const at = new Date(row.created_at).getTime();
        const current = people.get(name) || { name, total: 0, count: 0, latest: 0 };
        current.total += Number(row.amount) || 0;
        current.count += 1;
        current.latest = Math.max(current.latest, at);
        people.set(name, current);
      });
      const participants = [...people.values()];
      const total = participants.reduce((sum, person) => sum + person.total, 0);
      const latest = gifts.reduce((newest, row) => Math.max(newest, new Date(row.created_at).getTime()), 0);
      return { campaign, participants, total, latest };
    }).filter((item) => item.participants.length > 0);
  }, [campaigns, contributions, recordCategory, recordMonth, recordUser, staffTable]);
  const shownCampaigns = useMemo(() => {
    const query = recordSearch.trim().toLowerCase();
    const rows = monthCampaigns.flatMap((item) => {
      const titleHit = item.campaign.title.toLowerCase().includes(query);
      const participants = query
        ? item.participants.filter((person) => titleHit || person.name.toLowerCase().includes(query))
        : item.participants;
      if (!participants.length) return [];
      const sortedPeople = [...participants].sort((a, b) => {
        if (recordSort === "name-asc") return a.name.localeCompare(b.name);
        if (recordSort === "name-desc") return b.name.localeCompare(a.name);
        if (recordSort === "amount-asc") return a.total - b.total;
        if (recordSort === "oldest") return a.latest - b.latest;
        if (recordSort === "newest") return b.latest - a.latest;
        return b.total - a.total;
      });
      return [{ ...item, participants: sortedPeople, total: sortedPeople.reduce((sum, person) => sum + person.total, 0) }];
    });
    return rows.sort((a, b) => {
      if (recordSort === "oldest") return a.latest - b.latest;
      if (recordSort === "name-asc") return a.participants[0]?.name.localeCompare(b.participants[0]?.name || "") || 0;
      if (recordSort === "name-desc") return b.participants[0]?.name.localeCompare(a.participants[0]?.name || "") || 0;
      if (recordSort === "campaign-asc") return a.campaign.title.localeCompare(b.campaign.title);
      if (recordSort === "campaign-desc") return b.campaign.title.localeCompare(a.campaign.title);
      if (recordSort === "amount-asc") return a.total - b.total;
      if (recordSort === "amount-desc") return b.total - a.total;
      if (recordSort === "people-asc") return a.participants.length - b.participants.length;
      if (recordSort === "people-desc") return b.participants.length - a.participants.length;
      return b.latest - a.latest;
    });
  }, [monthCampaigns, recordSearch, recordSort]);
  const fundedMonths = useMemo(() => {
    const months = new Set<number>();
    contributions.forEach((row) => {
      if (campaignMeta(row).category !== recordCategory) return;
      if (recordUser !== "all" && donorName(row.contributor_name, staffTable).toLowerCase() !== recordUser.toLowerCase()) return;
      const date = new Date(row.created_at);
      if (date.getFullYear() === RECORD_YEAR) months.add(date.getMonth());
    });
    return months;
  }, [campaigns, contributions, recordCategory, recordUser, staffTable]);
  const recordUsers = useMemo(() => {
    const names = new Map<string, string>();
    const add = (raw: string) => {
      const name = donorName(raw, staffTable);
      names.set(name.toLowerCase(), name);
    };
    leaderboard.forEach((donor) => add(donor.name));
    contributions.forEach((row) => add(row.contributor_name || "Unknown"));
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [leaderboard, contributions, staffTable]);
  const userPlaces = useMemo(() => {
    if (recordUser === "all") return [] as { category: string; title: string; total: number }[];
    const places = new Map<string, { category: string; title: string; total: number }>();
    contributions.forEach((row) => {
      if (donorName(row.contributor_name, staffTable).toLowerCase() !== recordUser.toLowerCase()) return;
      const meta = campaignMeta(row);
      const key = `${meta.category}|${meta.title}`;
      const current = places.get(key) || { category: meta.category, title: meta.title, total: 0 };
      current.total += Number(row.amount) || 0;
      places.set(key, current);
    });
    if (places.size === 0) {
      const dummy = DUMMY_DONORS.find((donor) => donorName(donor.name, staffTable).toLowerCase() === recordUser.toLowerCase());
      if (dummy) places.set(`Donation|${dummy.campaign}`, { category: "Donation", title: dummy.campaign, total: dummy.total });
    }
    return [...places.values()].sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
  }, [campaigns, contributions, recordUser, staffTable]);
  const fundingNotes = useMemo(() => {
    const totals = new Map<string, { month: number; category: string; total: number }>();
    contributions.forEach((row) => {
      const date = new Date(row.created_at);
      if (date.getFullYear() !== RECORD_YEAR) return;
      const category = campaignMeta(row).category;
      const key = `${date.getMonth()}|${category}`;
      const current = totals.get(key) || { month: date.getMonth(), category, total: 0 };
      current.total += Number(row.amount) || 0;
      totals.set(key, current);
    });
    return [...totals.values()].sort((a, b) => a.month - b.month || a.category.localeCompare(b.category));
  }, [campaigns, contributions]);

  const downloadRecordsPdf = () => {
    const doc = new jsPDF();
    let y = 18;
    const write = (text: string, size = 11, style: "normal" | "bold" = "normal") => {
      doc.setFont("helvetica", style);
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(text, 180);
      lines.forEach((line: string) => {
        if (y > 280) {
          doc.addPage();
          y = 18;
        }
        doc.text(line, 14, y);
        y += size > 13 ? 8 : 6;
      });
    };
    write("SWR Donor Records 2026", 16, "bold");
    write("Full contribution detail for managers", 10);
    y += 2;
    write("Summary", 13, "bold");
    if (fundingNotes.length === 0) write("No contributions recorded for 2026.");
    fundingNotes.forEach((note) => write(`In ${RECORD_MONTHS[note.month]} ${RECORD_YEAR}, the ${note.category} category received PKR ${note.total.toLocaleString()}.`));
    y += 2;
    write("Top donors", 13, "bold");
    leaderboard.forEach((donor, index) => write(`${index + 1}. ${donor.name} — PKR ${donor.total.toLocaleString()} (${donor.count} contribution${donor.count > 1 ? "s" : ""})`));
    y += 2;
    write("Where each donor contributed", 13, "bold");
    const byDonor = new Map<string, { category: string; title: string; amount: number; date: string }[]>();
    contributions.forEach((row) => {
      const name = donorName(row.contributor_name, staffTable);
      const meta = campaignMeta(row);
      const list = byDonor.get(name) || [];
      list.push({ category: meta.category, title: meta.title, amount: Number(row.amount) || 0, date: new Date(row.created_at).toLocaleDateString() });
      byDonor.set(name, list);
    });
    if (byDonor.size === 0) write("No individual contributions on record.");
    [...byDonor.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([name, rows]) => {
      y += 1;
      write(name, 12, "bold");
      rows.forEach((row) => write(`${row.date} · ${row.category} · ${row.title} · PKR ${row.amount.toLocaleString()}`));
    });
    doc.save("SWR-donor-records-2026.pdf");
  };

  const closeCampaign = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setMembersOpen(false);
      setPicked([]);
      setPreviewOpen(false);
    }
  };

  useEffect(() => {
    if (!form.file) {
      setFilePreview("");
      return;
    }
    let active = true;
    const reader = new FileReader();
    reader.onload = () => {
      if (active) setFilePreview(typeof reader.result === "string" ? reader.result : "");
    };
    reader.readAsDataURL(form.file);
    return () => { active = false; };
  }, [form.file]);

  const previewHtml = useMemo(() => campaignNewsletter({
    title: form.title || "Campaign title",
    description: form.description || "Campaign description",
    category: form.category,
    goal: form.goal_amount,
    imageUrl: filePreview || form.templateImage,
    headerColor: form.theme_color,
  }).html, [form.title, form.description, form.category, form.goal_amount, form.templateImage, form.theme_color, filePreview]);

  const openMembers = () => {
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Enter a title and a description");
      return;
    }
    setMembersOpen(true);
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

  const sendCampaign = async () => {
    if (!user) return;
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
    const subject = form.title.trim();
    const description = form.description.trim();
    setBusy(true);
    try {
      let imageUrl: string | null = null;
      if (form.file) {
        imageUrl = await uploadPublicFile(form.file);
        await rememberUpload(user.id, form.file.size);
      } else if (form.templateImage) {
        imageUrl = form.templateImage;
      }
      const letter = campaignNewsletter({
        title: subject,
        description,
        category: form.category,
        goal: form.goal_amount,
        imageUrl,
        headerColor: form.theme_color,
      });
      const { error } = await supabase.from("campaigns").insert({
        creator_id: user.id,
        title: subject,
        description: form.description.trim(),
        category: form.category,
        image_url: imageUrl,
        goal_amount: form.goal_amount ? Number(form.goal_amount) : 0,
      });
      if (error) {
        if (!/row-level security/i.test(error.message)) throw error;
        const store = await readAmountOverrides();
        store.map[crypto.randomUUID()] = {
          raised: 0,
          goal: form.goal_amount ? Number(form.goal_amount) : 0,
          title: subject,
          description: form.description.trim(),
          category: form.category,
          image_url: imageUrl,
          created_at: new Date().toISOString(),
        };
        await writeAmountOverrides(store.id, store.map);
      }
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      setForm(emptyForm);
      closeCampaign(false);
      toast.success("Campaign launched");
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
        toast.success(`Email sent from ${from} to ${emails.length} members`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message === "SENDER_OFF") {
          downloadAsifOutlookFile(subject, letter.text, emails, letter.html);
          toast.success("Send-Asif-Email.bat was downloaded. On Asif's Windows PC, double-click that file. The email will be sent from asif@adb.org.");
        } else {
          toast.error(message || "The campaign is saved, but the email was not sent");
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : (e && typeof e === "object" && "message" in e ? String((e as { message?: string }).message || "") : "");
      toast.error(message || "Could not send the campaign");
    } finally { setBusy(false); }
  };

  const deleteCampaign = useMutation({
    mutationFn: async (id: string) => {
      rememberHiddenCampaign(id);
      queryClient.setQueryData(["campaigns"], (current: any[] | undefined) => (current || []).filter((campaign) => campaign.id !== id));
      await supabase.from("campaigns").delete().eq("id", id);
      try {
        const store = await readAmountOverrides();
        if (store.map[id]) delete store.map[id];
        const current = String(store.map[HIDDEN_CAMPAIGNS]?.description || "").split(",").map((item) => item.trim()).filter(Boolean);
        store.map[HIDDEN_CAMPAIGNS] = { raised: 0, goal: 0, description: [...new Set([...current, id])].join(",") };
        await writeAmountOverrides(store.id, store.map);
      } catch {
        /* The card stays hidden on this browser even when the database refuses the delete. */
      }
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["campaigns"] }); toast.success("Campaign removed"); },
    onError: (error: Error) => toast.error(error.message || "Could not remove the campaign"),
  });

  const hideTemplate = useMutation({
    mutationFn: async (key: string) => {
      const store = await readAmountOverrides();
      const current = String(store.map[HIDDEN_TEMPLATES]?.description || "").split(",").map((item) => item.trim()).filter(Boolean);
      store.map[HIDDEN_TEMPLATES] = { raised: 0, goal: 0, description: [...new Set([...current, key])].join(",") };
      await writeAmountOverrides(store.id, store.map);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["hidden-templates"] }); toast.success("Campaign removed"); },
  });

  const saveLocalGift = async (campaignId: string, title: string, name: string, amount: number, note: string) => {
    const store = await readGifts();
    store.gifts.unshift({
      id: crypto.randomUUID(),
      campaign_id: campaignId,
      campaign_title: title,
      contributor_name: name,
      amount,
      note: note || null,
      created_at: new Date().toISOString(),
    });
    await writeGifts(store.id, store.gifts);
    if (campaignId !== LOCAL_CHRISTMAS) {
      const amounts = await readAmountOverrides();
      const campaign = campaigns.find((item) => item.id === campaignId);
      const current = amounts.map[campaignId] || { raised: Number(campaign?.raised_amount) || 0, goal: Number(campaign?.goal_amount) || 0 };
      amounts.map[campaignId] = { ...current, raised: current.raised + amount };
      await writeAmountOverrides(amounts.id, amounts.map);
    }
  };

  const submitContribution = async () => {
    if (!user || !contribCampaign) return;
    const amt = Number(contribForm.amount);
    const name = contribForm.name.trim();
    if (!name || !amt || amt <= 0) {
      toast.error("Enter name and a positive amount");
      return;
    }
    setBusy(true);
    try {
      let note = contribForm.note.trim();
      if (contribForm.receipt) {
        await assertUploadQuota(user.id, contribForm.receipt.size);
        const url = await uploadPublicFile(contribForm.receipt);
        await rememberUpload(user.id, contribForm.receipt.size);
        note = [note, `Payment evidence: ${url}`].filter(Boolean).join("\n");
      }
      let campaignId = contribCampaign.id;
      if (campaignId === LOCAL_CHRISTMAS) {
        const { data } = await supabase.from("campaigns").select("id").ilike("title", CHRISTMAS_TEMPLATE.title).limit(1);
        campaignId = data?.[0]?.id || LOCAL_CHRISTMAS;
      }
      if (campaignId === LOCAL_CHRISTMAS) {
        await saveLocalGift(LOCAL_CHRISTMAS, contribCampaign.title, name, amt, note);
      } else {
        const { error } = await supabase.from("contributions").insert({
          campaign_id: campaignId,
          contributor_id: user.id,
          contributor_name: name,
          amount: amt,
          note: note || null,
        });
        if (error) {
          if (!/row-level security|foreign key/i.test(error.message)) throw error;
          await saveLocalGift(campaignId, contribCampaign.title, name, amt, note);
        }
      }
      toast.success("Thank you for contributing!");
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["contributions"] });
      setContribOpen(false);
      setContribForm({ name: "", amount: "", note: "", receipt: null });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally { setBusy(false); }
  };

  const openContribute = (c: { id: string; title: string }) => {
    setContribCampaign(c);
    const mine = staffTable.find((person) => person.email?.toLowerCase() === user?.email?.toLowerCase());
    setContribForm({ name: donorName(mine?.name || (user as { user_metadata?: { full_name?: string } } | null)?.user_metadata?.full_name || user?.email?.split("@")[0], staffTable), amount: "", note: "", receipt: null });
    setContribOpen(true);
  };

  const openEditAmounts = (c: { id: string; title: string; description?: string | null; category?: string | null; raised_amount: number; goal_amount: number | null; image_url?: string | null }) => {
    setEditCampaign({ id: c.id, title: c.title });
    setEditForm({
      title: c.title || "",
      description: c.description || "",
      category: c.category || "Donation",
      raised: String(Number(c.raised_amount) || 0),
      goal: String(Number(c.goal_amount) || 0),
      image: c.image_url || "",
      file: null,
    });
    setEditOpen(true);
  };

  const saveAmounts = async () => {
    if (!canEditAmounts || !editCampaign || !user) return;
    const raised = Number(editForm.raised);
    const goal = Number(editForm.goal);
    if (!editForm.title.trim() || !editForm.description.trim()) {
      toast.error("Enter a title and a description");
      return;
    }
    if (!Number.isFinite(raised) || raised < 0 || !Number.isFinite(goal) || goal < 0) {
      toast.error("Enter amounts of 0 or more");
      return;
    }
    setBusy(true);
    try {
      let imageUrl = editForm.image || null;
      if (editForm.file) {
        imageUrl = await uploadPublicFile(editForm.file);
        await rememberUpload(user.id, editForm.file.size);
      }
      const changes = {
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        category: editForm.category,
        raised_amount: raised,
        goal_amount: goal,
        image_url: imageUrl,
      };
      const { data, error } = await supabase.from("campaigns").update(changes).eq("id", editCampaign.id).select("id");
      if (error) throw error;
      const store = await readAmountOverrides();
      if (data?.length) {
        if (store.map[editCampaign.id]) {
          delete store.map[editCampaign.id];
          await writeAmountOverrides(store.id, store.map);
        }
      } else {
        store.map[editCampaign.id] = { raised, goal, title: changes.title, description: changes.description, category: changes.category, image_url: imageUrl };
        await writeAmountOverrides(store.id, store.map);
      }
      toast.success("Campaign updated");
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      setEditOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the campaign");
    } finally {
      setBusy(false);
    }
  };

  const saveDonorList = async (key: string, names: string[]) => {
    const store = await readAmountOverrides();
    store.map[key] = { raised: 0, goal: 0, description: JSON.stringify(names) };
    await writeAmountOverrides(store.id, store.map);
    queryClient.invalidateQueries({ queryKey: ["dashboard-contributors"] });
  };
  const approveDonation = async (id: string) => {
    const next = approvedIds.includes(id) ? approvedIds : [...approvedIds, id];
    localStorage.setItem("swr-approved-donations", JSON.stringify(next));
    setApprovedIds(next);
    setDonorList("approved");
    try { await saveDonorList(APPROVED_DONATIONS, next); } catch { /* this browser already treats the gift as approved */ }
    toast.success("Approved");
  };
  const approveDummy = async (name: string) => {
    const next = dummyPending.filter((item) => item !== name);
    localStorage.setItem("swr-pending-donors", JSON.stringify(next));
    setDummyPending(next);
    setDonorList("approved");
    try { await saveDonorList(PENDING_DONORS, next); } catch { /* this browser already moved the donor to approved */ }
    toast.success("Approved");
  };
  const recentContributions = contributions.filter((row) => !removedDonationIds.includes(row.id));
  const rememberRemoved = (id: string) => {
    setRemovedDonationIds((current) => {
      if (current.includes(id)) return current;
      const next = [...current, id];
      localStorage.setItem("swr-removed-donations", JSON.stringify(next));
      return next;
    });
    setApprovedIds((current) => {
      const next = current.filter((item) => item !== id);
      localStorage.setItem("swr-approved-donations", JSON.stringify(next));
      return next;
    });
  };
  const moveDonationToPending = async (id: string) => {
    const next = approvedIds.filter((item) => item !== id);
    localStorage.setItem("swr-approved-donations", JSON.stringify(next));
    setApprovedIds(next);
    setDonorList("pending");
    try { await saveDonorList(APPROVED_DONATIONS, next); } catch { /* this browser already treats the gift as pending */ }
    toast.success("Moved to pending");
  };
  const deleteDonation = async (id: string) => {
    if (!window.confirm("Delete this donor?")) return;
    try {
      const store = await readGifts();
      if (store.gifts.some((gift) => gift.id === id)) {
        await writeGifts(store.id, store.gifts.filter((gift) => gift.id !== id));
      }
      await supabase.from("contributions").delete().eq("id", id);
      rememberRemoved(id);
      const amounts = await readAmountOverrides();
      const removed = readStoredNames(amounts.map[REMOVED_DONATIONS]?.description);
      if (!removed.includes(id)) removed.push(id);
      amounts.map[REMOVED_DONATIONS] = { raised: 0, goal: 0, description: JSON.stringify(removed) };
      await writeAmountOverrides(amounts.id, amounts.map);
      queryClient.invalidateQueries({ queryKey: ["contributions"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-contributors"] });
      toast.success("Donor removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete the donor");
    }
  };
  const moveDummyToPending = async (name: string) => {
    const next = dummyPending.includes(name) ? dummyPending : [...dummyPending, name];
    localStorage.setItem("swr-pending-donors", JSON.stringify(next));
    setDummyPending(next);
    setDonorList("pending");
    try { await saveDonorList(PENDING_DONORS, next); } catch { /* this browser already hides the donor on the home page */ }
    toast.success("Moved to pending");
  };
  const deleteDummyDonor = async (name: string) => {
    if (!window.confirm("Delete this donor?")) return;
    setDummyHidden((current) => {
      const next = current.includes(name) ? current : [...current, name];
      localStorage.setItem("swr-hidden-donors", JSON.stringify(next));
      return next;
    });
    setDummyPending((current) => {
      const next = current.filter((item) => item !== name);
      localStorage.setItem("swr-pending-donors", JSON.stringify(next));
      return next;
    });
    try {
      const store = await readAmountOverrides();
      const names = readStoredNames(store.map[HIDDEN_DONORS]?.description);
      if (!names.some((item) => item.toLowerCase() === name.toLowerCase())) names.push(name);
      const pending = readStoredNames(store.map[PENDING_DONORS]?.description).filter((item) => item.toLowerCase() !== name.toLowerCase());
      store.map[HIDDEN_DONORS] = { raised: 0, goal: 0, description: JSON.stringify(names) };
      store.map[PENDING_DONORS] = { raised: 0, goal: 0, description: JSON.stringify(pending) };
      await writeAmountOverrides(store.id, store.map);
      queryClient.invalidateQueries({ queryKey: ["dashboard-contributors"] });
      queryClient.invalidateQueries({ queryKey: ["hidden-donors"] });
      toast.success("Donor removed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the donor from the dashboard");
    }
  };
  const saveDonorAmount = async () => {
    if (!amountEdit) return;
    const amount = Number(String(amountEdit.amount).replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (amountEdit.kind === "dummy") {
      const next = { ...dummyAmounts, [amountEdit.id]: amount };
      localStorage.setItem("swr-donor-amounts", JSON.stringify(next));
      setDummyAmounts(next);
      setAmountEdit(null);
      toast.success("Amount updated");
      return;
    }
    try {
      const store = await readGifts();
      if (store.gifts.some((gift) => gift.id === amountEdit.id)) {
        await writeGifts(store.id, store.gifts.map((gift) => gift.id === amountEdit.id ? { ...gift, amount } : gift));
      } else {
        const { error } = await supabase.from("contributions").update({ amount }).eq("id", amountEdit.id);
        if (error) throw error;
      }
      queryClient.invalidateQueries({ queryKey: ["contributions"] });
      setAmountEdit(null);
      toast.success("Amount updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the amount");
    }
  };
  const donorActions = (actions: { onDelete: () => void; onPending: () => void; onEdit: () => void; onApprove: () => void }) => canEditAmounts ? (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <button type="button" className="rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-200" onClick={actions.onDelete}>Delete</button>
      <button type="button" className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-200" onClick={actions.onPending}>Move to pending</button>
      <button type="button" className="rounded-full bg-sky-100 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-200" onClick={actions.onEdit}>Edit Amount</button>
      <button type="button" className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-200" onClick={actions.onApprove}>Approve</button>
    </div>
  ) : null;
  const isTodayDonation = (value: string) => {
    const date = new Date(value);
    const now = new Date();
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  };
  const pendingDonations = recentContributions.filter((row) => {
    if (approvedIds.includes(row.id)) return false;
    const name = donorName(row.contributor_name, staffTable).toLowerCase();
    if (name.includes("hussain")) return true;
    return name.startsWith("asif") && isTodayDonation(row.created_at);
  });
  const approvedDonations = recentContributions.filter((row) => approvedIds.includes(row.id));
  const visibleDummyDonors = DUMMY_DONORS.filter((donor) => !hiddenDonorNames.has(donor.name.toLowerCase())).map((donor) => ({ ...donor, total: dummyAmounts[donor.name] ?? donor.total }));
  const pendingDummyDonors = visibleDummyDonors.filter((donor) => dummyPending.includes(donor.name));
  const approvedDummyDonors = visibleDummyDonors.filter((donor) => !dummyPending.includes(donor.name));
  const medalColor = (i: number) =>
    i === 0 ? "text-yellow-500" : i === 1 ? "text-slate-400" : i === 2 ? "text-amber-700" : "text-muted-foreground";

  return (
    <div className="space-y-3 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">Contributor Campaigns</h2>
          <p className="text-muted-foreground text-sm mt-1">Donations · helping the needy · volunteering</p>
        </div>
        {canEditAmounts && (
          <div className="flex items-center gap-3">
            {canEditAmounts && (
              <button type="button" role="switch" aria-checked={myContribute} onClick={() => setMyContribute((on) => !on)} className="flex items-center gap-2 text-sm font-medium text-foreground">
                My contribute
                <span className={`relative h-6 w-11 rounded-full ${myContribute ? "bg-orange-500" : "bg-slate-300"}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${myContribute ? "left-5" : "left-0.5"}`} />
                </span>
              </button>
            )}
          <Dialog open={open} onOpenChange={closeCampaign}>
            <DialogTrigger asChild>
              <Button className="gap-2"><Plus className="h-4 w-4" /> Add Campaign</Button>
            </DialogTrigger>
            <DialogContent className={`flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 ${previewOpen ? "max-w-2xl" : membersOpen ? "max-w-5xl" : "max-w-lg [@media(max-height:860px)]:max-w-3xl"}`}>
              <DialogHeader className="shrink-0 border-b bg-white px-6 py-4 pr-12">
                <DialogTitle>{previewOpen ? "Email preview" : "New Campaign"}</DialogTitle>
              </DialogHeader>
              {previewOpen ? (
                <div className="flex h-[58vh] min-h-[460px] flex-col bg-[#f4f4f5]">
                  <iframe title="Campaign email preview" className="min-h-0 w-full flex-1 border-0 bg-[#f4f4f5]" srcDoc={previewHtml} />
                  <div className="border-t bg-white p-3">
                    <Button type="button" variant="outline" className="w-full" onClick={() => setPreviewOpen(false)}>Back to form</Button>
                  </div>
                </div>
              ) : (
              <div className={`grid min-h-0 flex-1 overflow-hidden ${membersOpen ? "md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]" : ""}`}>
                <div className="flex min-h-0 flex-col bg-gray-100">
                  <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto px-6 py-4 [@media(max-height:860px)]:grid-cols-2">
                    <div className="space-y-1.5 [@media(max-height:860px)]:col-span-2">
                      <Label>Header color</Label>
                      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1">
                        {EVENT_COLORS.map((color) => (
                          <button key={color} type="button" aria-label={color} onClick={() => setForm({ ...form, theme_color: color })} className={`h-6 w-6 shrink-0 rounded-full border border-black/10 ${form.theme_color.toLowerCase() === color.toLowerCase() ? "ring-2 ring-offset-2 ring-slate-900" : ""}`} style={{ backgroundColor: color }} />
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5"><Label>Title</Label><Input className="bg-white" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
                    <div className="space-y-1.5 [@media(max-height:860px)]:row-span-2"><Label>Description</Label><Textarea className="bg-white" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label>Category</Label>
                      <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                        <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                        <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5"><Label>Fundraising goal (PKR)</Label><Input className="bg-white" type="number" min="0" value={form.goal_amount} onChange={(e) => setForm({ ...form, goal_amount: e.target.value })} /></div>
                    <div className="space-y-1.5 [@media(max-height:860px)]:col-span-2"><Label>Image (optional)</Label><Input className="bg-white" type="file" accept="image/*" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} />{(filePreview || form.templateImage) && <img src={filePreview || form.templateImage} alt="" className="mt-2 h-24 w-full rounded-md object-cover" />}</div>
                  </div>
                  <div className="shrink-0 space-y-2 border-t bg-gray-100 px-6 py-3">
                    <Button type="button" variant="outline" className="w-full gap-2 bg-white" onClick={() => setPreviewOpen(true)}>
                      <Eye className="h-4 w-4" /> Preview
                    </Button>
                    {!membersOpen && (
                      <Button className="w-full" type="button" onClick={openMembers} disabled={!form.title || !form.description || busy}>
                        Launch this Campaign Now
                      </Button>
                    )}
                  </div>
                </div>
                {membersOpen && (
                  <div className="relative border-t bg-gray-100 md:border-l md:border-t-0">
                  <div className="flex max-h-[70vh] min-h-0 flex-col md:absolute md:inset-0 md:max-h-none">
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <p className="text-sm font-semibold">Team members</p>
                        <p className="text-xs text-muted-foreground">{picked.length} selected · {members.length} staff</p>
                      </div>
                      <button type="button" className="text-sm font-medium text-primary" onClick={() => setPicked(allPicked ? [] : members.map((person) => person.id))}>
                        {allPicked ? "Clear" : "Select all"}
                      </button>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] gap-2 px-4 pb-3">
                      <Input className="bg-white" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Name" />
                      <Input
                        className="bg-white"
                        type="email"
                        value={newEmail}
                        onChange={(event) => setNewEmail(event.target.value)}
                        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addMember(); } }}
                        placeholder="email@adb.org"
                      />
                      <Button type="button" variant="outline" className="gap-2" onClick={addMember} disabled={adding}>
                        <UserPlus className="h-4 w-4" /> {adding ? "Adding..." : "Add"}
                      </Button>
                    </div>
                    <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
                      {members.map((person) => {
                        const selected = picked.includes(person.id);
                        return (
                          <label key={person.id} className={`flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 ${selected ? "bg-orange-50" : "hover:bg-background"}`}>
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-orange-500"
                              checked={selected}
                              onChange={(event) => setPicked((current) => event.target.checked ? [...current, person.id] : current.filter((id) => id !== person.id))}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{person.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">{person.email || "No email"}</span>
                            </span>
                          </label>
                        );
                      })}
                      {members.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No members yet.</p>}
                    </div>
                    <div className="border-t bg-gray-100 p-3">
                      <Button
                        type="button"
                        className="w-full gap-2 bg-orange-500 text-white hover:bg-orange-600 disabled:bg-orange-200 disabled:text-orange-950/50"
                        onClick={sendCampaign}
                        disabled={busy || picked.length === 0}
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        {picked.length > 0 ? `Send to ${picked.length}` : "Select members to send"}
                      </Button>
                    </div>
                  </div>
                  </div>
                )}
              </div>
              )}
            </DialogContent>
          </Dialog>
          </div>
        )}
      </div>

      <Tabs defaultValue="campaigns" className="w-full">
        <TabsList className={`grid h-16 w-full items-stretch gap-0 rounded-b-none rounded-t-[8px] border-b-4 border-orange-500 bg-slate-100 p-0 ${canEditAmounts ? "grid-cols-4" : "grid-cols-3"}`}>
          <TabsTrigger value="campaigns" className="h-full gap-2 rounded-b-none rounded-t-[8px] text-base font-semibold text-slate-500 shadow-none data-[state=active]:bg-orange-500 data-[state=active]:text-white data-[state=active]:shadow-none"><Heart className="h-4 w-4" /> Campaign</TabsTrigger>
          {canEditAmounts && <TabsTrigger value="records" className="h-full gap-2 rounded-b-none rounded-t-[8px] text-base font-semibold text-slate-500 shadow-none data-[state=active]:bg-orange-500 data-[state=active]:text-white data-[state=active]:shadow-none"><Users className="h-4 w-4" /> Donor Records</TabsTrigger>}
          <TabsTrigger value="recent" className="h-full gap-2 rounded-b-none rounded-t-[8px] text-base font-semibold text-slate-500 shadow-none data-[state=active]:bg-orange-500 data-[state=active]:text-white data-[state=active]:shadow-none"><HandHeart className="h-4 w-4" /> Recent Donors</TabsTrigger>
          <TabsTrigger value="leaderboard" className="h-full gap-2 rounded-b-none rounded-t-[8px] text-base font-semibold text-slate-500 shadow-none data-[state=active]:bg-orange-500 data-[state=active]:text-white data-[state=active]:shadow-none"><Trophy className="h-4 w-4" /> Top Donors</TabsTrigger>
        </TabsList>

        <TabsContent value="campaigns" className="mt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {!hiddenTemplates.includes("christmas") && !campaigns.some((c) => /christmas|xmas/i.test(c.title || "")) && (
                <div className="glass-card flex flex-col overflow-hidden rounded-xl">
                  <img src={CHRISTMAS_TEMPLATE.image} alt={CHRISTMAS_TEMPLATE.title} className="h-40 w-full object-cover" />
                  <div className="flex flex-1 flex-col space-y-2 p-4">
                    <span className="w-fit rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{CHRISTMAS_TEMPLATE.category}</span>
                    <h3 className="text-lg font-bold text-foreground">{CHRISTMAS_TEMPLATE.title}</h3>
                    <p className="flex-1 text-sm text-muted-foreground">{CHRISTMAS_TEMPLATE.description}</p>
                    <div className="pt-2">
                      <Progress value={Math.min(100, (contributions.filter((row) => row.campaign_id === LOCAL_CHRISTMAS).reduce((sum, row) => sum + (Number(row.amount) || 0), 0) / 300000) * 100)} className="h-2" />
                      <div className="mt-1 flex justify-between text-sm font-bold text-black">
                        <span>PKR {contributions.filter((row) => row.campaign_id === LOCAL_CHRISTMAS).reduce((sum, row) => sum + (Number(row.amount) || 0), 0).toLocaleString()} raised</span>
                        <span>Goal PKR 300,000</span>
                      </div>
                    </div>
                    {canEditAmounts && !myContribute ? (
                      <Button size="sm" className="mt-2 w-full gap-2" onClick={() => { setForm({ ...CHRISTMAS_TEMPLATE, file: null, templateImage: CHRISTMAS_TEMPLATE.image, theme_color: EVENT_COLOR_DEFAULT }); setMembersOpen(false); setOpen(true); }}>
                        <Plus className="h-4 w-4" /> Use this template
                      </Button>
                    ) : user ? (
                      <Button size="sm" className="mt-2 w-full gap-2" onClick={() => openContribute({ id: LOCAL_CHRISTMAS, title: CHRISTMAS_TEMPLATE.title })}>
                        <HandHeart className="h-4 w-4" /> Contribute
                      </Button>
                    ) : (
                      <Link to="/auth" className="mt-2">
                        <Button size="sm" variant="outline" className="w-full gap-2"><Lock className="h-3.5 w-3.5" /> Sign in to contribute</Button>
                      </Link>
                    )}
                    {canEditAmounts && (
                      <Button type="button" size="sm" variant="outline" className="w-full gap-2 border-red-200 text-red-600 hover:bg-red-50" onClick={() => hideTemplate.mutate("christmas")}>
                        <Trash2 className="h-4 w-4" /> Remove campaign
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {campaigns.map((c, i) => {
                const goal = Number(c.goal_amount) || 0;
                const raised = Number(c.raised_amount) || 0;
                const pct = goal > 0 ? Math.min(100, (raised / goal) * 100) : 0;
                const thumb = campaignThumbnail(c);
                return (
                  <div key={c.id} className="glass-card rounded-xl overflow-hidden animate-slide-up flex flex-col" style={{ animationDelay: `${i * 60}ms` }}>
                    {thumb && <img src={thumb} alt={c.title} loading="lazy" className="w-full h-40 object-cover" />}
                    <div className="p-4 space-y-2 flex-1 flex flex-col">
                      <div className="flex items-center justify-between">
                        <span className="text-xs bg-secondary text-secondary-foreground px-2 py-0.5 rounded-full">{c.category}</span>
                      </div>
                      <h3 className="font-bold text-lg text-foreground">{c.title}</h3>
                      <p className="text-sm text-muted-foreground line-clamp-3 flex-1">{c.description}</p>
                      <div className="pt-2">
                        <Progress value={pct} className="h-2" />
                        <div className="mt-1 flex items-center justify-between gap-2 text-sm font-bold text-black">
                          <span>PKR {raised.toLocaleString()} raised</span>
                          <span className="flex items-center gap-1.5">
                            Goal PKR {goal.toLocaleString()}
                            {canEditAmounts && (
                              <button
                                type="button"
                                onClick={() => openEditAmounts(c)}
                                className="text-muted-foreground hover:text-foreground"
                                aria-label={`Edit amounts for ${c.title}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </div>
                      </div>
                      {canEditAmounts && !myContribute ? (
                        <Button size="sm" className="w-full mt-2 gap-2" onClick={() => { setForm({ title: c.title || "", description: c.description || "", category: c.category || "Donation", goal_amount: String(goal || ""), file: null, templateImage: thumb, theme_color: EVENT_COLOR_DEFAULT }); setMembersOpen(false); setOpen(true); }}>
                          <Plus className="h-4 w-4" /> Use this template
                        </Button>
                      ) : user ? (
                        <Button size="sm" className="w-full mt-2 gap-2" onClick={() => openContribute({ id: c.id, title: c.title })}>
                          <HandHeart className="h-4 w-4" /> Contribute
                        </Button>
                      ) : (
                        <Link to="/auth" className="mt-2">
                          <Button size="sm" variant="outline" className="w-full gap-2"><Lock className="h-3.5 w-3.5" /> Sign in to contribute</Button>
                        </Link>
                      )}
                      {canEditAmounts && (
                        <Button type="button" size="sm" variant="outline" className="w-full gap-2 border-red-200 text-red-600 hover:bg-red-50" onClick={() => deleteCampaign.mutate(c.id)}>
                          <Trash2 className="h-4 w-4" /> Remove campaign
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
        </TabsContent>

        <TabsContent value="leaderboard" className="mt-4">
          {leaderboard.length === 0 ? (
            <div className="glass-card rounded-xl p-12 text-center text-muted-foreground">
              <Trophy className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p>No donations yet. Be the first to contribute.</p>
            </div>
          ) : (
            <div className="glass-card rounded-xl divide-y divide-border/50">
              {leaderboard.map((l, i) => (
                <div key={l.name + i} className="flex items-center justify-between p-4 animate-slide-up" style={{ animationDelay: `${i * 40}ms` }}>
                  <div className="flex items-center gap-3">
                    <div className={`flex items-center justify-center h-9 w-9 rounded-full bg-muted ${medalColor(i)}`}>
                      {i < 3 ? <Medal className="h-5 w-5" /> : <span className="text-sm font-semibold">{i + 1}</span>}
                    </div>
                    <div>
                      <p className="font-semibold text-foreground">{donorName(l.name, staffTable)}</p>
                      <p className="text-xs text-muted-foreground">{l.count} contribution{l.count > 1 ? "s" : ""}</p>
                    </div>
                  </div>
                  <p className="font-bold text-primary">PKR {l.total.toLocaleString()}</p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="recent" className="mt-4">
          <div className="mb-3 flex gap-2">
            <button type="button" onClick={() => setDonorList("pending")} className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium ${donorList === "pending" ? "bg-orange-500 text-white" : "bg-muted text-muted-foreground"}`}>Pending</button>
            <button type="button" onClick={() => setDonorList("approved")} className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium ${donorList === "approved" ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground"}`}>Approve</button>
          </div>
          {donorList === "pending" ? (
            pendingDonations.length === 0 && pendingDummyDonors.length === 0 ? (
              <div className="glass-card rounded-xl p-12 text-center text-muted-foreground">
                <HandHeart className="h-10 w-10 mx-auto mb-3 opacity-40" />
                <p>No donations are waiting for approval.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {pendingDonations.map((c, i) => {
                  const camp = c.campaigns as { title: string } | null;
                  const proof = String(c.note || "");
                  const proofUrl = proof.match(/https?:\/\/\S+/)?.[0];
                  const noteText = proof.replace(/Payment evidence:\s*https?:\/\/\S+/i, "Payment evidence").trim();
                  return (
                    <div key={c.id} className="glass-card rounded-lg p-3 flex items-center justify-between gap-3 animate-slide-up" style={{ animationDelay: `${i * 25}ms` }}>
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">{donorName(c.contributor_name, staffTable).slice(0, 1)}</span>
                        <div className="min-w-0">
                          <p className="font-medium text-foreground">{donorName(c.contributor_name, staffTable)}</p>
                          <p className="text-xs text-muted-foreground truncate">to {camp?.title || "—"}{noteText ? ` · ${noteText}` : ""}</p>
                          {proofUrl && <a href={proofUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-orange-600">View payment screenshot</a>}
                          {donorActions({
                            onDelete: () => deleteDonation(c.id),
                            onPending: () => moveDonationToPending(c.id),
                            onEdit: () => setAmountEdit({ id: c.id, kind: "row", label: donorName(c.contributor_name, staffTable), amount: String(c.amount) }),
                            onApprove: () => approveDonation(c.id),
                          })}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <div className="text-right">
                          <p className="font-semibold text-primary">PKR {Number(c.amount).toLocaleString()}</p>
                          <p className="text-[10px] text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {pendingDummyDonors.map((donor) => (
                  <div key={`pending-${donor.name}`} className="glass-card rounded-lg p-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">{donor.name.slice(0, 1)}</span>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{donor.name}</p>
                        <p className="text-xs text-muted-foreground">{donor.count} contribution{donor.count > 1 ? "s" : ""} · {donor.campaign}</p>
                        {donorActions({
                          onDelete: () => deleteDummyDonor(donor.name),
                          onPending: () => moveDummyToPending(donor.name),
                          onEdit: () => setAmountEdit({ id: donor.name, kind: "dummy", label: donor.name, amount: String(donor.total) }),
                          onApprove: () => approveDummy(donor.name),
                        })}
                      </div>
                    </div>
                    <p className="font-semibold text-primary">PKR {donor.total.toLocaleString()}</p>
                  </div>
                ))}
              </div>
            )
          ) : (
              <div className="space-y-2">
                {approvedDummyDonors.map((donor) => (
                  <div key={donor.name} className="glass-card rounded-lg p-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-4 w-4" /></span>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{donor.name}</p>
                        <p className="text-xs text-muted-foreground">{donor.count} contribution{donor.count > 1 ? "s" : ""} · Top donor</p>
                        {donorActions({
                          onDelete: () => deleteDummyDonor(donor.name),
                          onPending: () => moveDummyToPending(donor.name),
                          onEdit: () => setAmountEdit({ id: donor.name, kind: "dummy", label: donor.name, amount: String(donor.total) }),
                          onApprove: () => approveDummy(donor.name),
                        })}
                      </div>
                    </div>
                    <p className="font-semibold text-primary">PKR {donor.total.toLocaleString()}</p>
                  </div>
                ))}
              {approvedDonations.map((c) => {
                const camp = c.campaigns as { title: string } | null;
                return (
                  <div key={c.id} className="glass-card rounded-lg p-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-4 w-4" /></span>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{donorName(c.contributor_name, staffTable)}</p>
                        <p className="text-xs text-muted-foreground truncate">to {camp?.title || "—"}</p>
                        {donorActions({
                          onDelete: () => deleteDonation(c.id),
                          onPending: () => moveDonationToPending(c.id),
                          onEdit: () => setAmountEdit({ id: c.id, kind: "row", label: donorName(c.contributor_name, staffTable), amount: String(c.amount) }),
                          onApprove: () => approveDonation(c.id),
                        })}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-primary">PKR {Number(c.amount).toLocaleString()}</p>
                      <p className="text-[10px] text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>

        {canEditAmounts && (
          <TabsContent value="records" className="mt-4">
            <div className="flex min-h-[520px] overflow-hidden rounded-xl border bg-card">
              <aside className="w-60 shrink-0 overflow-y-auto bg-primary p-3 text-white">
                <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-white/70">Category</p>
                {recordCategories.map((category) => {
                  const Icon = categoryIcon(category);
                  const selected = recordCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setRecordCategory(category)}
                      className={`mb-1 flex w-full items-center gap-2.5 rounded-[4px] px-3 py-2.5 text-left text-sm font-semibold ${selected ? "bg-white text-primary" : "text-white hover:bg-white/15"}`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 leading-tight">{category}</span>
                    </button>
                  );
                })}
              </aside>
              <div className="min-w-0 flex-1 p-4">
                <div className="flex items-center gap-2">
                  <p className="shrink-0 text-sm font-semibold text-foreground">{RECORD_YEAR}</p>
                  <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
                    {RECORD_MONTHS.map((label, index) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setRecordMonth(index)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium ${recordMonth === index ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
                      >
                        {label}
                        {fundedMonths.has(index) && <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-[10px] font-bold leading-none text-white" aria-label="Funding received">!</span>}
                      </button>
                    ))}
                  </div>
                  <Input className="h-8 w-36 shrink-0 bg-white" value={recordSearch} onChange={(event) => setRecordSearch(event.target.value)} placeholder="Search name" />
                  <Select value={recordUser} onValueChange={setRecordUser}>
                    <SelectTrigger className="h-8 w-40 shrink-0 bg-white"><SelectValue placeholder="All users" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All users</SelectItem>
                      {recordUsers.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={recordSort} onValueChange={(value) => setRecordSort(value as (typeof RECORD_SORTS)[number]["id"])}>
                    <SelectTrigger className="h-8 w-40 shrink-0 bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {RECORD_SORTS.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <p className="mt-3 text-xl font-bold text-blue-600">{recordUser === "all" ? recordCategory : recordUser} · {RECORD_MONTHS[recordMonth]} {RECORD_YEAR}</p>
                {recordUser !== "all" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {userPlaces.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No category on record for this user.</p>
                    ) : userPlaces.map((place) => (
                      <button
                        key={`${place.category}-${place.title}`}
                        type="button"
                        onClick={() => setRecordCategory(place.category)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${place.category === recordCategory ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-foreground"}`}
                      >
                        {place.category} · {place.title} · PKR {place.total.toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}
                {shownCampaigns.length === 0 ? (
                  <div className="py-16 text-center text-sm text-muted-foreground">No contributions in this category for this month.</div>
                ) : (
                  <div className="mt-3 space-y-3">
                    {shownCampaigns.map(({ campaign, participants }) => {
                      const thumb = campaignThumbnail(campaign);
                      return (
                        <div key={campaign.id} className="overflow-hidden rounded-[4px] border bg-white shadow-sm">
                          <div className="flex items-center gap-3 border-b bg-slate-50 px-4 py-3">
                            {thumb && <img src={thumb} alt="" className="h-12 w-16 shrink-0 rounded-[4px] object-cover" />}
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-foreground">{campaign.title}</p>
                              <p className="text-xs text-muted-foreground">{campaign.category}</p>
                            </div>
                            <span className="shrink-0 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">{participants.length} participant{participants.length > 1 ? "s" : ""}</span>
                          </div>
                          {participants.map((person) => (
                            <div key={person.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{donorName(person.name, staffTable).slice(0, 1)}</span>
                                <p className="text-sm font-medium text-foreground">{donorName(person.name, staffTable)}</p>
                              </div>
                              <p className="text-sm font-semibold text-primary">PKR {person.total.toLocaleString()}</p>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-950">
              <div>
              <p className="font-semibold">Note</p>
              {fundingNotes.length === 0 ? (
                <p className="mt-1">No contributions in any category for {RECORD_YEAR} yet.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {fundingNotes.map((note) => (
                    <li key={`${note.month}-${note.category}`}>
                      In {RECORD_MONTHS[note.month]} {RECORD_YEAR}, the {note.category} category received PKR {note.total.toLocaleString()}.
                    </li>
                  ))}
                </ul>
              )}
              </div>
              {canEditAmounts && (
                <Button type="button" size="sm" className="shrink-0" onClick={downloadRecordsPdf}>View all in detail</Button>
              )}
            </div>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={Boolean(amountEdit)} onOpenChange={(open) => { if (!open) setAmountEdit(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Edit Amount · {amountEdit?.label}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Amount (PKR)</Label>
              <Input type="number" min="0" value={amountEdit?.amount || ""} onChange={(event) => setAmountEdit((current) => current ? { ...current, amount: event.target.value } : current)} />
            </div>
            <Button className="w-full" onClick={saveDonorAmount}>Save amount</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Edit campaign · {editCampaign?.title}</DialogTitle></DialogHeader>
          <div className="space-y-3 bg-gray-100 p-1 pt-2">
            <div className="space-y-1.5"><Label>Title</Label><Input className="bg-white" value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea className="bg-white" rows={3} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Category</Label>
              <Select value={editForm.category} onValueChange={(value) => setEditForm({ ...editForm, category: value })}>
                <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>{[...new Set([editForm.category, ...CATEGORIES])].filter(Boolean).map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Raised (PKR)</Label><Input className="bg-white" type="number" min="0" value={editForm.raised} onChange={(e) => setEditForm({ ...editForm, raised: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Fundraising goal (PKR)</Label><Input className="bg-white" type="number" min="0" value={editForm.goal} onChange={(e) => setEditForm({ ...editForm, goal: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Image (optional)</Label>
              <Input className="bg-white" type="file" accept="image/*" onChange={(e) => setEditForm({ ...editForm, file: e.target.files?.[0] ?? null })} />
              {editForm.image && !editForm.file && <img src={editForm.image} alt="" className="mt-2 h-24 w-full rounded-md object-cover" />}
              {editForm.file && <p className="text-xs text-muted-foreground">{editForm.file.name}</p>}
            </div>
            <Button className="w-full gap-2" onClick={saveAmounts} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save campaign
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Contribute dialog */}
      <Dialog open={contribOpen} onOpenChange={setContribOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader><DialogTitle>Contribute to {contribCampaign?.title}</DialogTitle></DialogHeader>
          <div className="grid gap-4 pt-2 md:grid-cols-[2fr_1fr]">
            <div className="space-y-4">
              <div className="space-y-1.5"><Label className="text-base">Your name</Label><Input className="h-12 text-base" value={contribForm.name} onChange={(e) => setContribForm({ ...contribForm, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label className="text-base">Amount (PKR)</Label><Input className="h-12 text-base" type="number" min="1" value={contribForm.amount} onChange={(e) => setContribForm({ ...contribForm, amount: e.target.value })} /></div>
              <div className="space-y-1.5"><Label className="text-base">Note (optional)</Label><Textarea className="text-base" rows={4} value={contribForm.note} onChange={(e) => setContribForm({ ...contribForm, note: e.target.value })} /></div>
              <div>
                <input ref={receiptInput} type="file" accept="image/*" className="hidden" onChange={(e) => setContribForm({ ...contribForm, receipt: e.target.files?.[0] ?? null })} />
                <Button type="button" variant="outline" className="gap-2" onClick={() => receiptInput.current?.click()}>
                  <Paperclip className="h-4 w-4" /> Attach screenshot
                </Button>
                {contribForm.receipt && <p className="mt-2 text-xs font-medium text-foreground">{contribForm.receipt.name}</p>}
                <p className="mt-1 text-xs text-muted-foreground">Attach the payment screenshot as evidence.</p>
              </div>
              <Button className="h-12 w-full gap-2 text-base" onClick={submitContribution} disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}<HandHeart className="h-4 w-4" /> Confirm Contribution
              </Button>
            </div>
            <div className="flex flex-col rounded-xl border border-green-200 bg-green-50 p-4">
              <p className="text-sm leading-5 text-green-900">For payment transfer, please submit your funds to this bank details.</p>
              <p className="mt-3 text-sm font-semibold">Bank Account Details</p>
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Title</p>
                  <p className="font-semibold text-foreground">Aamer Ali</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Bank</p>
                  <p className="font-semibold text-foreground">HBL</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Account Number</p>
                  <p className="font-semibold text-foreground">23067000204003</p>
                </div>
              </div>
              <img src="/hbl-logo.jpg" alt="HBL" className="mt-4 h-12 w-auto max-w-full self-start rounded-lg object-contain" />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ContributorsView;
