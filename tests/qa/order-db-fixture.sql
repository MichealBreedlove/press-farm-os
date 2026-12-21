-- Disposable database ONLY. Minimal schema and chef RLS predicates used by
-- the real migration; not a complete Supabase schema or a production seed.
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE TABLE public.restaurant_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, restaurant_id uuid NOT NULL);
CREATE TABLE public.delivery_dates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), date date UNIQUE NOT NULL, ordering_open boolean NOT NULL DEFAULT true);
CREATE TABLE public.availability_items(id uuid PRIMARY KEY, restaurant_id uuid NOT NULL, delivery_date date NOT NULL, status text NOT NULL DEFAULT 'available');
CREATE TABLE public.orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, chef_id uuid NOT NULL,
 delivery_date date NOT NULL, status text NOT NULL DEFAULT 'draft', freeform_notes text, submitted_at timestamptz,
 closed_for_ordering boolean NOT NULL DEFAULT false, last_edited_by uuid, last_edited_at timestamptz, last_submission_token text, event_date date
);
CREATE UNIQUE INDEX one_regular_kitchen_day ON public.orders(restaurant_id,delivery_date) WHERE event_date IS NULL;
CREATE TABLE public.order_items(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
 availability_item_id uuid NOT NULL REFERENCES public.availability_items(id), quantity_requested numeric(10,2) NOT NULL,
 unit_price_at_order numeric, unit_type text, size_label text, color_key text, variety_key text,
 menu_section text, created_by uuid, notes text
);
GRANT SELECT ON public.restaurant_users,public.delivery_dates,public.availability_items TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.orders TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.order_items TO authenticated;
ALTER TABLE public.restaurant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY chef_memberships ON public.restaurant_users FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY chef_dates ON public.delivery_dates FOR SELECT TO authenticated USING (true);
CREATE POLICY chef_availability ON public.availability_items FOR SELECT TO authenticated USING (restaurant_id IN (SELECT restaurant_id FROM public.restaurant_users));
CREATE POLICY chef_orders_select ON public.orders FOR SELECT TO authenticated USING (restaurant_id IN (SELECT restaurant_id FROM public.restaurant_users));
CREATE POLICY chef_orders_insert ON public.orders FOR INSERT TO authenticated WITH CHECK (restaurant_id IN (SELECT restaurant_id FROM public.restaurant_users));
CREATE POLICY chef_orders_update ON public.orders FOR UPDATE TO authenticated USING (restaurant_id IN (SELECT restaurant_id FROM public.restaurant_users) AND NOT closed_for_ordering) WITH CHECK (restaurant_id IN (SELECT restaurant_id FROM public.restaurant_users) AND NOT closed_for_ordering);
CREATE POLICY chef_lines_select ON public.order_items FOR SELECT TO authenticated USING (order_id IN (SELECT id FROM public.orders));
CREATE POLICY chef_lines_insert ON public.order_items FOR INSERT TO authenticated WITH CHECK (order_id IN (SELECT id FROM public.orders WHERE NOT closed_for_ordering));
CREATE POLICY chef_lines_update ON public.order_items FOR UPDATE TO authenticated USING (order_id IN (SELECT id FROM public.orders WHERE NOT closed_for_ordering)) WITH CHECK (order_id IN (SELECT id FROM public.orders WHERE NOT closed_for_ordering));
CREATE POLICY chef_lines_delete ON public.order_items FOR DELETE TO authenticated USING (order_id IN (SELECT id FROM public.orders WHERE NOT closed_for_ordering));
