import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { extraLineId } from "@/lib/delivery-write";
import { planDeliveryRows } from "@/lib/materialize-deliveries";
import { rollupByMonth } from "@/lib/reports/aggregate";

// Use a disposable Unix socket on the hosted Linux runner. No connection
// strings, environment credentials, TCP listener or live database.
const run = process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_OS === "Linux";
it.skipIf(!run)("reconciles real generated lines, header trigger and crop view in isolated PostgreSQL", () => {
  const version = readdirSync("/usr/lib/postgresql").map(Number).filter(n => n >= 15).sort((a, b) => b - a)[0];
  if (!version) throw new Error("The SQL fixture needs PostgreSQL 15+ on the Linux runner");
  const bin = "/usr/lib/postgresql/" + version + "/bin";
  const root = mkdtempSync(join(tmpdir(), "farm-finance-"));
  const db = join(root, "data");
  const exec = (name: string, args: string[], input = "") =>
    execFileSync(join(bin, name), args, { env: { NODE_ENV: "test", PATH: "/usr/bin:/bin", LC_ALL: "C", HOME: root },
      encoding: "utf8", timeout: 15000, input });
  const sql = (input: string) => exec("psql",
    ["-X", "-w", "-h", root, "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"], input).trim();
  const source = (file: string) => readFileSync(join("supabase/migrations", file), "utf8");
  const functionSql = source("003_functions_triggers.sql");
  const deliverySql = source("005_delivery_tracking.sql");
  const start = functionSql.indexOf("FUNCTION update_delivery_total()");
  const trigger = "CREATE " + functionSql.slice(start, functionSql.indexOf("$$ LANGUAGE plpgsql;", start) + "$$ LANGUAGE plpgsql;".length);
  const tables = deliverySql.slice(deliverySql.indexOf("CREATE TABLE deliveries ("), deliverySql.indexOf("-- updated_at triggers"));
  const restaurant = "11111111-1111-4111-8111-111111111111";
  const crop = "22222222-2222-4222-8222-222222222222";
  const delivery = "33333333-3333-4333-8333-333333333333";
  const date = "2026-12-21";
  let started = false;
  try {
    exec("initdb", ["-D", db, "--no-sync", "--no-locale", "-E", "UTF8", "-U", "postgres", "-A", "trust"]);
    exec("pg_ctl", ["-D", db, "-l", join(root, "postgres.log"), "-o", "-F -c listen_addresses='' -k " + root, "-w", "start"]);
    started = true;
    sql(`
      CREATE TABLE restaurants(id uuid PRIMARY KEY);
      CREATE TABLE items(id uuid PRIMARY KEY, name text, category text, unit_type text);
      ${trigger}
      ${tables}
      ${source("050_delivery_item_size.sql")}
      ALTER TABLE delivery_items ADD COLUMN IF NOT EXISTS is_bonus boolean DEFAULT false;
      ${source("065_report_item_revenue_view.sql")}
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE TABLE farms(id uuid PRIMARY KEY);
      INSERT INTO farms VALUES (gen_random_uuid());
      CREATE TABLE farm_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid, key text, value text, UNIQUE(farm_id,key));
      ALTER TABLE deliveries ADD COLUMN closed_at timestamptz;
      ALTER TABLE delivery_items ADD COLUMN received_at timestamptz, ADD COLUMN packed_at timestamptz,
        ADD COLUMN dropped_at timestamptz, ADD COLUMN source_tray_id uuid, ADD COLUMN bonus_note text;
      ${source("135_delivery_integrity.sql")}
      ${source("139_report_item_measures.sql")}
      ${source("140_mail_claims.sql")}
      INSERT INTO restaurants VALUES ('${restaurant}');
      INSERT INTO items VALUES ('${crop}', 'Kale Mix', 'greens', 'lg');
    `);
    // Same crop and unit throughout. Identical physical totals can have
    // different revenue when the extra is priced differently or given away.
    for (const [count, extraQty, price, expected] of [
      [8, 8, 2, 32],
      [8, 8, 0, 16],
      [8, 3, 1.5, 20.50],
      [5, 3, 1.5, 14.50],
      [0, 3, 1.5, 4.50],
    ]) {
      const id = extraLineId(delivery);
      const order = { id: "order", status: "fulfilled", restaurant_id: restaurant, order_items: [{
        id: "item", quantity_requested: 8, quantity_fulfilled: count, is_shorted: count < 8,
        unit_type: "lg", size_label: "Large", unit_price_at_order: 2, availability_item: { item: { id: crop } },
      }] };
      const plan = planDeliveryRows({ date, orders: [order],
        existingDeliveries: [{ id: delivery, restaurant_id: restaurant, status: "logged" }],
        existingDeliveryItems: [{ id, delivery_id: delivery, item_id: crop, unit: "lg", size_label: null, is_bonus: true, added_as_extra: true }],
      });
      const inserts = plan.rowsToInsert.map(row => `
        INSERT INTO delivery_items(delivery_id,item_id,unit,quantity,unit_price,size_label)
        VALUES ('${row.delivery_id}','${row.item_id}','${row.unit}',${row.quantity},${row.unit_price},'${row.size_label}');
      `).join("\n");
      const result = sql(`
        BEGIN;
        INSERT INTO deliveries(id,delivery_date,restaurant_id,status) VALUES ('${delivery}','${date}','${restaurant}','logged');
        INSERT INTO delivery_items(id,delivery_id,item_id,unit,quantity,unit_price,is_bonus)
          VALUES ('${id}','${delivery}','${crop}','lg',${extraQty},${price},true);
        ${inserts}
        SELECT d.total_value, v.total_revenue, v.total_qty FROM deliveries d CROSS JOIN report_item_revenue v;
        ROLLBACK;
      `).split("|").map(Number);
      expect(result).toEqual([expected, expected, count + extraQty]);
      const month = rollupByMonth([{ delivery_date: date, total_value: result[0] }], [], () => restaurant);
      expect(month["2026-12"].by_restaurant[restaurant]).toBe(expected);
    }
    const group = {
      delivery_date: date, restaurant_id: restaurant, status: "logged", action: "Create",
      lines: [{ item_id: crop, unit: "lg", quantity: 2, unit_price: 10, size_label: "Palm" },
              { item_id: crop, unit: "lg", quantity: 3, unit_price: 11, is_bonus: true, bonus_note: "fresh" }],
    };
    const save = (groups: unknown[], importing = true, preview = false) =>
      `SELECT save_delivery_logs('${JSON.stringify(groups)}'::jsonb,${importing},${preview});`;
    const count = () => sql("SELECT count(*) FROM deliveries;");
    expect(JSON.parse(sql(save([group], true, true))).actions).toEqual(["Create"]);
    expect(count()).toBe("0");
    const receipt = JSON.parse(sql(save([group])));
    expect(receipt.lines).toBe(2);
    expect(receipt.deliveries[0].total_value).toBe(53);
    expect(sql("SELECT count(*),sum(total_revenue) FROM report_item_measures;").split("|").map(Number)).toEqual([2, 53]);
    expect(sql("SELECT has_table_privilege('anon','farm_mail_claims','SELECT'),has_table_privilege('authenticated','farm_mail_claims','SELECT'),has_table_privilege('service_role','farm_mail_claims','INSERT');")).toBe("f|f|t");
    sql("INSERT INTO farm_mail_claims(occurrence, recipients) VALUES ('weekly-0',ARRAY['a@example.test']);");
    expect(() => sql("INSERT INTO farm_mail_claims(occurrence, recipients) VALUES ('weekly-0',ARRAY['a@example.test']);")).toThrow(/duplicate key/);
    const snapshot = () => sql(`SELECT jsonb_build_object('id',d.id,'updated_at',d.updated_at,
      'delivery_date',d.delivery_date,'restaurant_id',d.restaurant_id,'status',d.status,
      'action','Update','lines',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.quantity) FROM delivery_items l WHERE l.delivery_id=d.id))
      FROM deliveries d;`);
    const original = snapshot();
    const saved = JSON.parse(original);
    const changed = { ...saved, lines: [{ ...saved.lines[0], quantity: 1 }, saved.lines[1]] };
    expect(() => sql(save([{ ...saved, lines: [saved.lines[0]] }]))).toThrow(/INCOMPLETE_DELIVERY/);
    expect(() => sql(save([{ ...saved, updated_at:"2020-01-01" }]))).toThrow(/STALE_DELIVERY/);
    // A failing second group must roll back the first edit and its month lock.
    const badGroup = { ...group, delivery_date: "2026-12-22",
      lines: [{ ...group.lines[0], item_id: "00000000-0000-0000-0000-000000000001" }] };
    expect(() => sql(save([changed, badGroup]))).toThrow(/foreign key/);
    expect(snapshot()).toBe(original);
    expect(sql("SELECT count(*) FROM farm_settings;")).toBe("0");
    expect(JSON.parse(sql(save([changed]))).deliveries[0].total_value).toBe(43);
    const latest = JSON.parse(snapshot());
    expect(latest.lines.map((l: any) => l.id)).toEqual(saved.lines.map((l: any) => l.id));
    expect(latest.lines[1]).toMatchObject({ is_bonus: true, bonus_note: "fresh" });
    const edit = { ...latest, lines: [latest.lines[0]], removed_line_ids: [latest.lines[1].id] };
    expect(() => sql(save([edit]))).toThrow(/INCOMPLETE_DELIVERY/);
    expect(JSON.parse(sql(save([edit], false))).deliveries[0].total_value).toBe(10);
    sql("UPDATE deliveries SET closed_at=now();");
    expect(() => sql(save([JSON.parse(snapshot())]))).toThrow(/LOCKED_DELIVERY/);
    expect(sql("SELECT total_value FROM deliveries;")).toBe("10.00");
  } finally {
    if (started) exec("pg_ctl", ["-D", db, "-m", "fast", "-w", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
