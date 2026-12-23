-- Synthetic additions to order-db-fixture, isolated PostgreSQL only.
CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA auth TO service_role;
ALTER TABLE order_items ADD COLUMN picked_at timestamptz, ADD COLUMN received_at timestamptz,
  ADD COLUMN quantity_fulfilled numeric, ADD COLUMN is_shorted boolean DEFAULT false, ADD COLUMN replacement_item_id uuid,
  ADD COLUMN replacement_label text, ADD COLUMN replacement_unit text, ADD COLUMN replacement_quantity numeric;
CREATE TABLE profiles(id uuid PRIMARY KEY,role text,is_active boolean);
CREATE TABLE deliveries(id uuid PRIMARY KEY,restaurant_id uuid,delivery_date date,status text,closed_at timestamptz);
CREATE TABLE delivery_items(id uuid PRIMARY KEY,delivery_id uuid,item_id uuid,quantity numeric,unit text,is_bonus boolean,received_at timestamptz);
CREATE TABLE farm_tasks(id uuid PRIMARY KEY,status text);
CREATE TABLE farm_settings(id uuid PRIMARY KEY,key text,value jsonb);
CREATE TABLE planting_harvests(id uuid PRIMARY KEY,order_item_id uuid,source text,quantity numeric,unit text,notes text,
  created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
CREATE FUNCTION update_time() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;
CREATE TRIGGER update_time BEFORE UPDATE ON planting_harvests FOR EACH ROW EXECUTE FUNCTION update_time();
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
