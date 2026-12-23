"""Real PostgreSQL concurrency test using synthetic data and actual migrations.
Run only inside CI's throwaway Postgres service. No Supabase or app credentials.
"""
import concurrent.futures
import json
import os
import subprocess
import threading
import uuid
from pathlib import Path

assert os.environ.get("PGHOST") == "127.0.0.1"
assert os.environ.get("PGDATABASE") == "pressfarm_qa"
ROOT = Path(__file__).resolve().parents[2]
def psql(sql=None, file=None, error=None):
    cmd = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
    if file:
        cmd += ["-f", str(ROOT / file)]
    result = subprocess.run(cmd, input=sql, text=True, capture_output=True, timeout=30)
    if error:
        assert result.returncode and error in result.stderr, result.stderr
        return None
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()
def lit(s):
    return "'" + str(s).replace("'", "''") + "'"
def uid():
    return str(uuid.uuid4())

psql(file="tests/qa/order-db-fixture.sql")
psql(file="supabase/migrations/123_atomic_kitchen_submissions.sql")
psql(file="supabase/migrations/124_restrict_submission_grants.sql")
psql(file="tests/qa/field-db-fixture.sql")
psql(file="supabase/migrations/126_field_progress.sql")
chef_a, chef_b, chef_u, outsider = [uid() for _ in range(4)]
press, under = uid(), uid()
tomato, basil, mint, under_tomato = [uid() for _ in range(4)]
day = "2099-01-07"
psql("INSERT INTO restaurant_users(user_id,restaurant_id) VALUES " +
     ",".join("(" + lit(u) + "," + lit(r) + ")" for u,r in [(chef_a,press),(chef_b,press),(chef_u,under)]) +
     "; INSERT INTO delivery_dates(date) VALUES (" + lit(day) + "); INSERT INTO availability_items(id,restaurant_id,delivery_date) VALUES " +
     ",".join("(" + lit(i) + "," + lit(r) + "," + lit(day) + ")" for i,r in [(tomato,press),(basil,press),(mint,press),(under_tomato,under)]) + ";")
def submission(actor, kitchen, items, token, note="", hold=False, edit=None, revision=None, error=None, role="authenticated", delivery_day=day):
    lines = [{"availability_item_id":i,"quantity_requested":q,"unit_type":"lbs","unit_price_at_order":2.50} for i,q in items]
    args = [lit(kitchen),lit(delivery_day),lit(note),lit(json.dumps(lines))+"::jsonb",lit(token),
            lit(edit) if edit else "NULL",lit(revision) if revision else "NULL"]
    sql = "BEGIN; SET LOCAL ROLE "+role+"; SET LOCAL request.jwt.claim.sub="+lit(actor)+"; SELECT public.submit_kitchen_order_v2("+",".join(args)+");"
    if hold:
        sql += " SELECT pg_sleep(1);"
    result = psql(sql+" COMMIT;",error=error)
    if error:
        return
    return json.loads(next(l for l in result.splitlines() if l.startswith("{")))
def parallel(*operations):
    barrier=threading.Barrier(len(operations))
    def run(op):
        barrier.wait(timeout=5)
        return op()
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(operations)) as pool:
        futures=[pool.submit(run,op) for op in operations]
        return [f.result(timeout=35) for f in futures]

# Two chefs concurrently submit into an initially empty kitchen/day. Both
# overlapping and different items must survive, with exactly one order.
a,b,u=parallel(
    lambda:submission(chef_a,press,[(tomato,5),(basil,2)],"chef-a","A note",hold=True),
    lambda:submission(chef_b,press,[(tomato,4),(mint,3)],"chef-b","B note",hold=True),
    lambda:submission(chef_u,under,[(under_tomato,6)],"chef-u",hold=True))
assert a["order_id"]==b["order_id"] and u["order_id"]!=a["order_id"]
assert psql("SELECT count(*) FROM orders")=="2"
def qty(order,item):
    return psql("SELECT coalesce(sum(quantity_requested),0)::text FROM order_items WHERE order_id="+lit(order)+" AND availability_item_id="+lit(item))
assert float(qty(a["order_id"],tomato))==9
assert float(qty(a["order_id"],basil))==2
assert float(qty(a["order_id"],mint))==3
assert float(qty(u["order_id"],under_tomato))==6
notes=psql("SELECT freeform_notes FROM orders WHERE id="+lit(a["order_id"]))
assert "A note" in notes and "B note" in notes
print("PASS: simultaneous submissions preserve both chefs, notes, separate kitchens, and one order per kitchen/day")
# Retry after the second chef has submitted, and simultaneous duplicate requests.
for actor,token,items in [(chef_a,"chef-a",[(tomato,5)]),(chef_b,"chef-b",[(tomato,4)])]:
    assert submission(actor,press,items,token)["replayed"]
assert float(qty(a["order_id"],tomato))==9
r1,r2=parallel(lambda:submission(chef_a,press,[(tomato,1)],"retry",hold=True),
               lambda:submission(chef_a,press,[(tomato,1)],"retry",hold=True))
assert sorted([r1["replayed"],r2["replayed"]])==[False,True]
assert float(qty(a["order_id"],tomato))==10
print("PASS: delayed and simultaneous retries never double quantities")
# A deliberate edit from a stale revision must not overwrite later contributions.
revision=psql("SELECT last_edited_at FROM orders WHERE id="+lit(a["order_id"]))
submission(chef_b,press,[(basil,1)],"late")
submission(chef_a,press,[(tomato,1)],"stale-edit",edit=a["order_id"],revision=revision,error="ORDER_CHANGED")
assert float(qty(a["order_id"],tomato))==10 and float(qty(a["order_id"],basil))==3
print("PASS: stale edit cannot erase a later chef addition")
submission(outsider,press,[(tomato,99)],"outsider",error="ORDER_FORBIDDEN")
submission(chef_u,press,[(tomato,99)],"wrong-restaurant",error="ORDER_FORBIDDEN")
submission(chef_a,press,[(under_tomato,99)],"wrong-availability",error="AVAILABILITY_CHANGED")
submission(chef_a,press,[(tomato,99)],"anon",role="anon",error="permission denied")
assert float(qty(a["order_id"],tomato))==10
print("PASS: unauthenticated/cross-kitchen users and wrong-kitchen availability denied")
psql("UPDATE delivery_dates SET ordering_open=false WHERE date="+lit(day))
assert submission(chef_a,press,[(tomato,1)],"retry")["replayed"]
submission(chef_a,press,[(tomato,99)],"closed",error="ORDERING_CLOSED")
assert float(qty(a["order_id"],tomato))==10
print("PASS: retry after cutoff succeeds without mutation; new orders rejected")

# Two identical, intentional requests by one chef are separate additions.
# A covering chef can add more; retrying an old token must add nothing.
addon_day = "2099-01-14"
carrots, greens = uid(), uid()
psql(f"""INSERT INTO delivery_dates(date) VALUES ('{addon_day}');
INSERT INTO availability_items(id,restaurant_id,delivery_date) VALUES
('{carrots}','{press}','{addon_day}'), ('{greens}','{press}','{addon_day}');""")
basket = [(carrots, 2), (greens, 1)]
first = submission(chef_a, press, basket, "first", delivery_day=addon_day)
second = submission(chef_a, press, basket, "second", delivery_day=addon_day)
third = submission(chef_b, press, [(carrots, 3)], "third", delivery_day=addon_day)
order_id = first["order_id"]
assert all(r["order_id"] == order_id and r["replayed"] is False for r in (first, second, third))
assert psql(f"SELECT id FROM orders WHERE restaurant_id='{press}' AND delivery_date='{addon_day}'") == order_id
assert float(qty(order_id, carrots)) == 7 and float(qty(order_id, greens)) == 2
retry = submission(chef_a, press, basket, "first", delivery_day=addon_day)
assert retry["replayed"] is True and retry["order_id"] == order_id
assert float(qty(order_id, carrots)) == 7 and float(qty(order_id, greens)) == 2
print("PASS: three fresh kitchen submissions combine on one day and replaying the first adds nothing")
print("All 6 database scenarios passed (disposable Postgres, synthetic membership and RLS)")

# Exercise actual triggers against the same two chefs, rather than setting
# expected trigger outputs in a mock client.
manager, hand, disabled = uid(),uid(),uid()
psql(f"INSERT INTO profiles VALUES ('{manager}','admin',true),('{hand}','harvester',true),('{disabled}','admin',false); UPDATE delivery_dates SET ordering_open=true;")
def field_line(item, bonus=False):
    table, column, condition = ("delivery_items","quantity","id") if bonus else ("order_items","quantity_requested","availability_item_id")
    return json.loads(psql(f"SELECT json_build_object('id',id,'qty',{column},'version',field_version,'bonus',{'true' if bonus else 'false'}) FROM {table} WHERE {condition}='{item}';"))
def tap(lines,stage="pick",checked=True,actor=manager,token=None,error=None,role="service_role",date=day):
    data = lit(json.dumps(lines))
    sql = f"SET ROLE {role}; SELECT apply_field_change('{actor}','{date}','{token or uid()}','{stage}',{str(checked).lower()},{data}::jsonb);"
    result=psql(sql,error=error)
    if not error:
        return json.loads(result)
mint0=field_line(mint)
tap([mint0],actor=disabled,error="FIELD_FORBIDDEN")
tap([mint0],date="2099-01-06",error="FIELD_CHANGED")
tap([mint0],role="authenticated",error="permission denied")
tap([mint0],role="anon",error="permission denied")
token=uid()
out=parallel(lambda:tap([mint0],actor=hand,token=token),lambda:tap([mint0],actor=hand,token=token))
assert sorted([e["replayed"] for e in out])==[False,True]
assert field_line(mint)["version"]==token
assert psql(f"SELECT count(*) FROM field_activity WHERE actor_id='{hand}' AND changes ? 'picked_at'")=="1"
tap([mint0],checked=False,actor=hand,token=token,error="FIELD_CHANGED")
tap([field_line(mint)],stage="pack",actor=hand,error="FIELD_FORBIDDEN")
print("PASS: offline replay, version, role, date, identity and single audit event")
submission(chef_a,press,[(mint,2)],"extra-1")
submission(chef_b,press,[(mint,3)],"extra-2")
assert psql(f"SELECT quantity_requested=8 AND pick_credit=3 AND picked_at IS NULL FROM order_items WHERE availability_item_id='{mint}'")=="t"
old=field_line(mint)
psql(f"SET ROLE service_role; INSERT INTO planting_harvests (id,order_item_id,source,quantity,unit) VALUES ('{uid()}','{mint0['id']}','pick',3,'lbs');")
assert psql("SELECT count(*) FROM planting_harvests")=="0"
tap([old],actor=hand)
psql(f"SET ROLE service_role; INSERT INTO planting_harvests (id,order_item_id,source,quantity,unit) VALUES ('{uid()}','{mint0['id']}','pick',8,'lbs');")
tap([field_line(mint)],actor=hand,checked=False)
assert psql("SELECT quantity=3 AND field_estimate FROM planting_harvests")=="t"
tap([field_line(mint)],actor=hand)
assert psql("SELECT quantity=8 AND field_estimate FROM planting_harvests")=="t"
psql("SET ROLE service_role; UPDATE planting_harvests SET quantity=4, notes=NULL")
submission(chef_b,press,[(mint,3)],"extra-3")
assert psql(f"SELECT quantity_requested=11 AND pick_credit=8 AND picked_at IS NULL FROM order_items WHERE availability_item_id='{mint}'")=="t"
tap([old,field_line(under_tomato)],error="FIELD_CHANGED")
assert not field_line(under_tomato)["version"]==token
assert psql(f"SELECT picked_at IS NULL FROM order_items WHERE availability_item_id='{under_tomato}'")=="t"
revision=psql("SELECT last_edited_at FROM orders WHERE id="+lit(a["order_id"]))
submission(chef_a,press,[(mint,1)],"replace",edit=a["order_id"],revision=revision,error="HARVEST_STARTED")
assert float(qty(a["order_id"],tomato))==10
print("PASS: additions expose remaining quantity, stale batch rolls back, chef replacement protects picked lines")
delivery, bonus = uid(),uid()
psql(f"INSERT INTO deliveries VALUES ('{delivery}','{press}','{day}','logged',NULL); INSERT INTO delivery_items VALUES ('{bonus}','{delivery}','{tomato}',4,'lbs',true,NULL,NULL,NULL,NULL);")
psql(f"UPDATE order_items SET is_shorted=true,quantity_fulfilled=0 WHERE availability_item_id='{basil}'")
tap([field_line(basil)],error="FIELD_CHANGED")
tap([field_line(basil)],stage="pack",error="FIELD_CHANGED")
psql(f"UPDATE order_items SET replacement_label='Alternative',replacement_quantity=2 WHERE availability_item_id='{basil}'")
tap([field_line(mint)])
assert psql("SELECT quantity=4 AND NOT field_estimate FROM planting_harvests")=="t"
tap([field_line(mint)],checked=False)
assert psql("SELECT quantity FROM planting_harvests")=="4"
psql("UPDATE planting_harvests SET quantity=2,notes='Measured at harvest.'")
print("PASS: delayed estimate insert, supplemental undo and blank-note manager correction")
tap([field_line(mint)])
assert psql("SELECT quantity FROM planting_harvests")=="2"
def load_pack():
    return [field_line(mint),field_line(basil),field_line(bonus,True)]
tap(load_pack(),stage="drop",error="FIELD_CHANGED")
tap(load_pack(),stage="pack")
tap([field_line(mint)],checked=False,error="FIELD_CHANGED")
tap(load_pack(),stage="drop")
psql(f"UPDATE order_items SET size_label='large' WHERE id='{mint0['id']}'",error="HARVEST_STARTED")
tap(load_pack(),stage="pack",checked=False,error="FIELD_CHANGED")
tap(load_pack(),stage="drop",checked=False)
tap(load_pack(),stage="drop")
psql(f"UPDATE delivery_items SET received_at=now() WHERE id='{bonus}'")
tap(load_pack(),stage="drop",checked=False,error="FIELD_CHANGED")
psql("UPDATE deliveries SET status='finalized',closed_at=now()")
tap([field_line(tomato)],error="FIELD_CHANGED")
tap([field_line(under_tomato)])
print("PASS: independent packing and delivery, shortage, substitution, extra, measured pick, receipt and signed kitchen locks")
psql(f"""SET ROLE service_role; SET request.headers='{{"x-pf-actor":"{manager}"}}';
INSERT INTO farm_settings VALUES ('{uid()}','ops_stock_v1_sample','{{"secret":"omit"}}'),('{uid()}','misc','{{}}');
INSERT INTO farm_tasks VALUES ('{uid()}','open');""")
assert psql(f"SELECT count(*) FROM field_activity WHERE actor_id='{manager}' AND entity IN ('farm_tasks','farm_settings') AND NOT changes::text LIKE '%secret%'")=="2"
assert psql(f"SELECT count(*)>0 FROM field_activity WHERE actor_id='{chef_b}' AND changes ? 'quantity_requested'")=="t"
psql("SET ROLE authenticated; SELECT * FROM field_activity",error="permission denied")
psql("SET ROLE service_role; DELETE FROM field_activity",error="permission denied")
print("PASS: actor IDs, stock redaction and restricted history access")
# Read back a real custom-format dump into a fresh database in the same CI service.
# The image's client tools always match the service's PostgreSQL major version.
if os.environ.get("GITHUB_ACTIONS") == "true":
    containers=subprocess.check_output(["docker","ps","--filter","ancestor=postgres:17","--format","{{.ID}}"],text=True).splitlines()
    assert len(containers)==1
    def pgtool(*args, data=None):
        return subprocess.run(["docker","exec","-i",containers[0],*args],input=data,capture_output=True,check=True,timeout=30).stdout
    archive=pgtool("pg_dump","-U","postgres","-Fc","pressfarm_qa")
    pgtool("createdb","-U","postgres","field_restore_qa")
    pgtool("pg_restore","-U","postgres","--exit-on-error","-d","field_restore_qa",data=archive)
    query="""SELECT jsonb_build_array((SELECT jsonb_agg(x ORDER BY id) FROM orders x),
      (SELECT jsonb_agg(x ORDER BY id) FROM order_items x),(SELECT jsonb_agg(x ORDER BY id) FROM field_activity x),
      (SELECT jsonb_agg(x ORDER BY token) FROM field_receipts x),(SELECT jsonb_agg(x ORDER BY id) FROM delivery_items x),
      (SELECT jsonb_agg(x ORDER BY id) FROM farm_settings x),(SELECT jsonb_agg(x ORDER BY id) FROM planting_harvests x),
      (SELECT jsonb_agg(x ORDER BY id) FROM deliveries x),(SELECT jsonb_agg(x ORDER BY id) FROM farm_tasks x));"""
    assert pgtool("psql","-U","postgres","-XqAt","-d","field_restore_qa","-c",query).decode().strip()==psql(query)
    print("PASS: restored the synthetic database and compared orders, progress, receipts, activity, work, stock, yields and deliveries")
