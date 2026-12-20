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
  } finally {
    if (started) exec("pg_ctl", ["-D", db, "-m", "fast", "-w", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
