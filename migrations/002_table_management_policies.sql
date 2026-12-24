-- Optional safety migration for Table & Floor Management.
-- Does NOT recreate existing tables or add duplicate columns.
-- Review before running in Supabase SQL Editor.

-- 1. Enforce at most ONE active session per table at the database level.
CREATE UNIQUE INDEX IF NOT EXISTS table_sessions_one_active_per_table_idx
  ON public.table_sessions (table_id)
  WHERE status = 'active';

-- 1b. Enforce unique sequential KOT numbers within each table session.
CREATE UNIQUE INDEX IF NOT EXISTS kot_tickets_session_number_unique_idx
  ON public.kot_tickets (table_session_id, kot_number);

-- 2. Helpful indexes for fast lookup of tables per floor and sessions per table.
CREATE INDEX IF NOT EXISTS idx_restaurant_tables_floor_id
  ON public.restaurant_tables (floor_id);

CREATE INDEX IF NOT EXISTS idx_table_sessions_table_id_status
  ON public.table_sessions (table_id, status);

CREATE INDEX IF NOT EXISTS idx_orders_table_session_id
  ON public.orders (table_session_id)
  WHERE table_session_id IS NOT NULL;

-- 3. Keep RLS enabled on all Table & KOT tables.
ALTER TABLE public.floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kot_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kot_ticket_items ENABLE ROW LEVEL SECURITY;

-- 4. Owner/Manager RLS policies matching the existing ProtectedRoute.jsx email pattern.
--    Only run these if matching policies do not already exist in your database.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'floors' AND policyname = 'staff_manage_floors'
  ) THEN
    CREATE POLICY staff_manage_floors
      ON public.floors
      FOR ALL
      TO authenticated
      USING (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'))
      WITH CHECK (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'restaurant_tables' AND policyname = 'staff_manage_restaurant_tables'
  ) THEN
    CREATE POLICY staff_manage_restaurant_tables
      ON public.restaurant_tables
      FOR ALL
      TO authenticated
      USING (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'))
      WITH CHECK (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'table_sessions' AND policyname = 'staff_manage_table_sessions'
  ) THEN
    CREATE POLICY staff_manage_table_sessions
      ON public.table_sessions
      FOR ALL
      TO authenticated
      USING (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'))
      WITH CHECK (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'kot_tickets' AND policyname = 'staff_manage_kot_tickets'
  ) THEN
    CREATE POLICY staff_manage_kot_tickets
      ON public.kot_tickets
      FOR ALL
      TO authenticated
      USING (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'))
      WITH CHECK (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'kot_ticket_items' AND policyname = 'staff_manage_kot_ticket_items'
  ) THEN
    CREATE POLICY staff_manage_kot_ticket_items
      ON public.kot_ticket_items
      FOR ALL
      TO authenticated
      USING (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'))
      WITH CHECK (lower(auth.jwt() ->> 'email') IN ('ownerpanel123@gmail.com', 'managerpanel123@gmail.com'));
  END IF;
END $$;
