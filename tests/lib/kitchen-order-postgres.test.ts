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
      CREATE TABLE order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid REFERENCES orders(id),availability_item_id uuid,quantity_requested numeric,unit_price_at_order numeric,unit_type text,size_label text,color_key text,variety_key text,menu_section text,created_by uuid,notes text);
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
  } finally {
    if(started) exec("pg_ctl",["-D",db,"-m","fast","-w","stop"]);
    rmSync(root,{recursive:true,force:true});
  }
}, 60000);
