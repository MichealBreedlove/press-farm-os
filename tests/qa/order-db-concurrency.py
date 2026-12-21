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
chef_a, chef_b, chef_u, outsider = [uid() for _ in range(4)]
press, under = uid(), uid()
tomato, basil, mint, under_tomato = [uid() for _ in range(4)]
day = "2099-01-07"
psql("INSERT INTO restaurant_users(user_id,restaurant_id) VALUES " +
     ",".join("(" + lit(u) + "," + lit(r) + ")" for u,r in [(chef_a,press),(chef_b,press),(chef_u,under)]) +
     "; INSERT INTO delivery_dates(date) VALUES (" + lit(day) + "); INSERT INTO availability_items(id,restaurant_id,delivery_date) VALUES " +
     ",".join("(" + lit(i) + "," + lit(r) + "," + lit(day) + ")" for i,r in [(tomato,press),(basil,press),(mint,press),(under_tomato,under)]) + ";")
def submission(actor, kitchen, items, token, note="", hold=False, edit=None, revision=None, error=None, role="authenticated"):
    lines = [{"availability_item_id":i,"quantity_requested":q,"unit_type":"lbs","unit_price_at_order":2.50} for i,q in items]
    args = [lit(kitchen),lit(day),lit(note),lit(json.dumps(lines))+"::jsonb",lit(token),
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
print("All 5 database scenarios passed (disposable Postgres, synthetic membership and RLS)")
