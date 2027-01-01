import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const run = process.env.GITHUB_ACTIONS === "true" && process.env.RUNNER_OS === "Linux";
it.skipIf(!run)("serializes concurrent chefs, keeps kitchen portions independent, rejects stale edits and replays safely", async () => {
  const version = readdirSync("/usr/lib/postgresql").map(Number).filter(n => n >= 15).sort((a,b) => b-a)[0];
  const bin = `/usr/lib/postgresql/${version}/bin`;
  const root = mkdtempSync(join(tmpdir(), "farm-order-"));
  const db = join(root, "data");
  const env = { NODE_ENV: "test" as const, PATH: "/usr/bin:/bin", LC_ALL: "C", HOME: root };
  const exec = (name:string, args:string[], input="") => execFileSync(join(bin,name),args,{env,encoding:"utf8",timeout:15000,input});
  const args = ["-X","-w","-h",root,"-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"];
  const sql = (s:string) => exec("psql",args,s).trim();
  const asyncSql = async (s:string) => (await promisify(execFile)(join(bin,"psql"), [...args,"-c",s], {env,encoding:"utf8",timeout:15000})).stdout.trim();
  const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
  const [press,under,chefA,chefB,chefU,basil,pea,underBasil] = Array.from({length:8},(_,i)=>id(i+1));
  const date="2026-12-21";
  const asChef=(chef:string, statement:string)=>`SET ROLE authenticated; SET request.jwt.claim.sub='${chef}'; ${statement}`;
  const submit=(restaurant:string,crop:string,qty:number,token:string,edit="NULL",revision="NULL")=>`SELECT submit_kitchen_order_v2('${restaurant}','${date}','${token}', '[{"availability_item_id":"${crop}","quantity_requested":${qty},"unit_type":"lbs","unit_price_at_order":2,"notes":"${token}"}]'::jsonb,'${token}',${edit},${revision});`;
  let started=false;
  try {
    exec("initdb",["-D",db,"--no-sync","--no-locale","-E","UTF8","-U","postgres","-A","trust"]);
    exec("pg_ctl",["-D",db,"-l",join(root,"postgres.log"),"-o","-F -c listen_addresses='' -k "+root,"-w","start"]);
    started=true;
    sql(`CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
      CREATE TABLE restaurant_users(restaurant_id uuid,user_id uuid);
      CREATE TABLE delivery_dates(date date PRIMARY KEY,ordering_open boolean);
      CREATE TABLE availability_items(id uuid PRIMARY KEY,restaurant_id uuid,delivery_date date,status text);
      CREATE TABLE orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),restaurant_id uuid,delivery_date date,event_date date,status text,freeform_notes text,submitted_at timestamptz,chef_id uuid,last_edited_by uuid,last_edited_at timestamptz,last_submission_token text);
      CREATE UNIQUE INDEX order_kitchen_day ON orders(restaurant_id,delivery_date) WHERE event_date IS NULL;
      CREATE TABLE order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES orders(id) ON DELETE CASCADE,availability_item_id uuid,quantity_requested numeric,unit_price_at_order numeric,unit_type text,size_label text,color_key text,variety_key text,menu_section text,created_by uuid,notes text);
      GRANT USAGE ON SCHEMA auth TO authenticated; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
      INSERT INTO restaurant_users VALUES ('${press}','${chefA}'),('${press}','${chefB}'),('${under}','${chefU}');
      INSERT INTO delivery_dates VALUES ('${date}',true);
      INSERT INTO availability_items VALUES ('${basil}','${press}','${date}','available'),('${pea}','${press}','${date}','available'),('${underBasil}','${under}','${date}','available');
      ${readFileSync(join("supabase/migrations","123_atomic_kitchen_submissions.sql"),"utf8")}`);
    // Both chefs believe they are starting the first order. Only one header; 2+3.
    await Promise.all([asyncSql(asChef(chefA,`BEGIN; ${submit(press,basil,2,"a")} SELECT pg_sleep(0.4); COMMIT;`)),asyncSql(asChef(chefB,submit(press,basil,3,"b")))]);
    expect(sql(`SELECT count(*) FROM orders WHERE restaurant_id='${press}'`)).toBe("1");
    expect(sql(`SELECT count(*)||':'||sum(quantity_requested) FROM order_items WHERE availability_item_id='${basil}'`)).toBe("1:5");
    const revision=sql(`SELECT last_edited_at FROM orders WHERE restaurant_id='${press}'`);
    const order=sql(`SELECT id FROM orders WHERE restaurant_id='${press}'`);
    await Promise.all([asyncSql(asChef(chefB,submit(press,basil,1,"c"))),asyncSql(asChef(chefA,submit(press,pea,4,"d"))),asyncSql(asChef(chefU,submit(under,underBasil,7,"e")))]);
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE availability_item_id='${basil}'`)).toBe("6");
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE availability_item_id='${pea}'`)).toBe("4");
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE availability_item_id='${underBasil}'`)).toBe("7");
    // Delayed replay of first submission after later submissions is a no-op.
    expect(sql(asChef(chefA,submit(press,basil,2,"a")))).toContain('"replayed": true');
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE availability_item_id='${basil}'`)).toBe("6");
    await expect(asyncSql(asChef(chefA,submit(press,basil,2,"edit",`'${order}'`,`'${revision}'`)))).rejects.toThrow("ORDER_CHANGED");
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE availability_item_id='${basil}'`)).toBe("6");
    await expect(asyncSql(asChef(chefU,submit(press,basil,99,"wrong")))).rejects.toThrow("ORDER_FORBIDDEN");

    // Exercise the full migration on this disposable cluster. These extra columns
    // are the field-progress, catalog, account and audit dependencies it uses.
    const [admin, eventKitchen, eventActor, eventItem, mint, second] = [9,10,11,12,13,14].map(id);
    const day = "2026-12-22", next = "2026-12-23";
    sql(`
      CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE profiles(id uuid PRIMARY KEY,role text,is_active boolean,full_name text);
      INSERT INTO profiles VALUES ('${admin}','admin',true,'Manager');
      CREATE TABLE restaurants(id uuid PRIMARY KEY,slug text);
      INSERT INTO restaurants VALUES ('${press}','press'),('${eventKitchen}','events');
      INSERT INTO restaurant_users VALUES ('${eventKitchen}','${eventActor}');
      INSERT INTO delivery_dates VALUES ('${day}',true),('${next}',true);
      ALTER TABLE orders ADD COLUMN event_name text;
      ALTER TABLE order_items ADD COLUMN picked_at timestamptz, ADD COLUMN packed_at timestamptz,
        ADD COLUMN dropped_at timestamptz, ADD COLUMN received_at timestamptz,
        ADD COLUMN pick_credit numeric DEFAULT 0, ADD COLUMN is_shorted boolean DEFAULT false,
        ADD COLUMN field_version uuid DEFAULT gen_random_uuid();
      CREATE TABLE event_requests(order_item_id uuid REFERENCES order_items(id) ON DELETE SET NULL);
      CREATE TABLE planting_harvests(order_item_id uuid REFERENCES order_items(id) ON DELETE CASCADE);
      CREATE TABLE order_audit(order_id uuid REFERENCES orders(id) ON DELETE CASCADE,restaurant_id uuid,
        delivery_date date,actor_id uuid,actor_name text,action text,detail jsonb);
      CREATE TABLE items(id uuid PRIMARY KEY, is_archived boolean DEFAULT false);
      INSERT INTO items(id) VALUES ('${mint}'),('${second}');
      ALTER TABLE availability_items ALTER COLUMN id SET DEFAULT gen_random_uuid(),
        ADD COLUMN item_id uuid REFERENCES items(id), ADD COLUMN limited_qty numeric, ADD COLUMN cycle_notes text,
        ADD COLUMN available_sizes text, ADD COLUMN available_colors text, ADD COLUMN available_varieties text,
        ADD COLUMN available_units text, ADD COLUMN published_at timestamptz,
        ADD CONSTRAINT menu_identity UNIQUE(item_id,restaurant_id,delivery_date);
      INSERT INTO availability_items(id,restaurant_id,delivery_date,status,item_id,published_at) VALUES
        ('${eventItem}','${eventKitchen}','${day}','available','${mint}',now()),
        ('${id(15)}','${press}','${day}','available','${mint}',now()),
        ('${id(16)}','${press}','${day}','unavailable','${second}',now());
      GRANT SELECT ON items,event_requests TO authenticated;
      GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
      BEGIN;
      ${readFileSync(join("supabase/migrations","136_order_integrity.sql"),"utf8")}
      COMMIT;
    `);
    const snapshot=(oid:string)=>sql(`SELECT jsonb_build_object('date',delivery_date,'status',status,'notes',freeform_notes,
      'revision',coalesce(last_edited_at,submitted_at),'lines',
      (SELECT jsonb_object_agg(id::text,jsonb_build_array(quantity_requested,field_version)) FROM order_items WHERE order_id=o.id))
      FROM orders o WHERE id='${oid}'`);
    const editLine=(quantity:number,existing?:string)=>({
      item_id:mint, quantity_requested:quantity, unit_type:"lbs", unit_price_at_order:2, _existingId:existing,created_by:chefA,
    });
    const edit=(oid:string,snap:string,target:string,lines:object[])=>`SET ROLE service_role;
      SELECT admin_edit_order_v1('${oid}','${admin}','${snap}'::jsonb,'${target}','reviewed','${JSON.stringify(lines)}'::jsonb)`;
    const v3=(qty:number,token:string)=>asChef(chefA,`SELECT submit_kitchen_order_v3('${press}','${day}',NULL,
      '[{"availability_item_id":"${id(15)}","quantity_requested":${qty},"unit_price_at_order":2,"unit_type":"lbs"}]'::jsonb,
      '${token}','request-${qty}')`);
    const source = JSON.parse(sql(v3(2,"initial"))).order_id;
    const lineId = sql(`SELECT id FROM order_items WHERE order_id='${source}'`);
    const stale = snapshot(source);
    expect(JSON.parse(sql(v3(2,"initial"))).replayed).toBe(true);
    expect(()=>sql(v3(3,"initial"))).toThrow("SUBMISSION_CHANGED");
    sql(v3(3,"addition"));
    expect(()=>sql(edit(source,stale,day,[editLine(2,lineId)]))).toThrow("ORDER_CHANGED");
    expect(sql(`SELECT quantity_requested FROM order_items WHERE id='${lineId}'`)).toBe("5");
    expect(sql(edit(source,snapshot(source),day,[editLine(2,lineId)]))).toBe(source);
    expect(sql(edit(source,snapshot(source),next,[editLine(2,lineId)]))).toBe(source);
    expect(sql(`SELECT status FROM availability_items WHERE restaurant_id='${press}' AND
      item_id='${second}' AND delivery_date='${next}'`)).toBe("unavailable");

    // A rejected second contribution must roll back the first and leave both
    // headers intact. On retry the matching additions add 3 + 4 to 2 exactly once.
    const moving = JSON.parse(sql(v3(3,"later"))).order_id;
    const firstLine = sql(`SELECT id FROM order_items WHERE order_id='${moving}'`);
    const saved = snapshot(moving);
    const total = () => sql(`SELECT sum(quantity_requested) FROM order_items WHERE order_id='${source}'`);
    expect(()=>sql(edit(moving,saved,next,[editLine(3,firstLine),editLine(-1)]))).toThrow("EMPTY_ORDER");
    expect(total()).toBe("2");
    expect(snapshot(moving)).toBe(saved);
    sql(`INSERT INTO event_requests VALUES ('${firstLine}')`);
    expect(sql(edit(moving,saved,next,[editLine(3,firstLine),editLine(4)]))).toBe(source);
    expect(sql("SELECT order_item_id FROM event_requests")).toBe(lineId);
    expect(total()).toBe("9");
    sql(`INSERT INTO planting_harvests VALUES ('${lineId}')`);
    expect(()=>sql(`SET ROLE service_role; DELETE FROM orders WHERE id='${source}'`)).toThrow("HARVEST_STARTED");
    expect(sql("SELECT count(*) FROM planting_harvests")).toBe("1");

    // A visible-only replacement from a stale editor must preserve a hidden line.
    const hiddenOrder=JSON.parse(sql(v3(1,"with-hidden"))).order_id;
    const visibleLine=sql(`SELECT id FROM order_items WHERE order_id='${hiddenOrder}'`);
    sql(edit(hiddenOrder,snapshot(hiddenOrder),day,[editLine(1,visibleLine),{...editLine(2),item_id:second}]));
    const hiddenRevision=sql(`SELECT last_edited_at FROM orders WHERE id='${hiddenOrder}'`);
    const partial=asChef(chefA,`SELECT submit_kitchen_order_v3('${press}','${day}',NULL,
      '[{"availability_item_id":"${id(15)}","quantity_requested":4,"unit_price_at_order":2,"unit_type":"lbs"}]'::jsonb,
      'partial','partial-edit','${hiddenOrder}','${hiddenRevision}')`);
    expect(() => sql(partial)).toThrow("SEPARATE_CHOICES");
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE order_id='${hiddenOrder}'`)).toBe("3");
    expect(JSON.parse(sql(v3(1,"add-anyway"))).order_id).toBe(hiddenOrder);
    expect(sql(`SELECT sum(quantity_requested) FROM order_items WHERE order_id='${hiddenOrder}'`)).toBe("4");

    const event=(token:string,qty=2)=>`SET ROLE service_role; SELECT submit_event_order_v1(
      '${eventActor}','${eventKitchen}','${day}','${next}','Farm dinner','Dinner',
      '[{"availability_item_id":"${eventItem}","quantity_requested":${qty},"unit_price_at_order":2,"unit_type":"lbs"}]'::jsonb,
      '${token}','event-${qty}')`;
    const pair=await Promise.all([asyncSql(event("first")),asyncSql(event("first"))]);
    expect(pair.map(row=>JSON.parse(row).replayed).sort()).toEqual([false,true]);
    expect(()=>sql(event("first",3))).toThrow("SUBMISSION_CHANGED");
    const eventOne=JSON.parse(pair[0]).order_id;
    const eventTwo=JSON.parse(sql(event("second"))).order_id;
    for (const oid of [eventOne,eventTwo]) {
      const eventLine=sql(`SELECT id FROM order_items WHERE order_id='${oid}'`);
      expect(sql(edit(oid,snapshot(oid),next,[editLine(2,eventLine)]))).toBe(oid);
    }
    expect(sql(`SELECT count(*) FROM orders WHERE restaurant_id='${eventKitchen}' AND delivery_date='${next}'`)).toBe("2");
  } finally {
    if(started) exec("pg_ctl",["-D",db,"-m","fast","-w","stop"]);
    rmSync(root,{recursive:true,force:true});
  }
}, 60000);
