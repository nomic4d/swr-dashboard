-- Let managers and admins create campaigns, matching the update policy.
DROP POLICY IF EXISTS "Staff can create campaigns" ON public.campaigns;
CREATE POLICY "Staff can create campaigns" ON public.campaigns FOR INSERT
  WITH CHECK (
    auth.uid() = creator_id
    AND (
      public.has_role(auth.uid(), 'staff')
      OR public.has_role(auth.uid(), 'admin')
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('nom.studios@gmail.com', 'manager@organization.org', 'asif@adb.org')
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          AND p.role IN ('admin', 'manager')
      )
    )
  );
