CREATE TABLE IF NOT EXISTS public.inbox_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL,
  recipient_key TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('manager', 'staff')),
  body TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inbox_messages_conversation_idx ON public.inbox_messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS inbox_messages_recipient_idx ON public.inbox_messages (recipient_key, created_at);

ALTER TABLE public.inbox_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Inbox is open to the app" ON public.inbox_messages;
CREATE POLICY "Inbox is open to the app" ON public.inbox_messages
  FOR ALL USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.inbox_messages TO anon, authenticated;
