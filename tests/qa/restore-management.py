"""Rehearse recovery in the isolated CI PostgreSQL service, never a linked project."""
import os
import subprocess


def service():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("PGHOST") != "127.0.0.1":
        raise RuntimeError("Requires the disposable GitHub Actions service")
    db, = subprocess.check_output([
        "docker", "ps", "--filter", "ancestor=postgres:17", "--format", "{{.ID}}"
    ], text=True).splitlines()
    return db


container = service()


def run(*command, data=None):
    result = subprocess.run(["docker", "exec", "-i", container, *command], input=data,
                            stdout=subprocess.PIPE, check=True, timeout=45)
    return result.stdout


def query(database, sql):
    return run("psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", database, "-c", sql)


def verify(source, tables, fn, check):
    target = source + "_restored"
    # Compare full datasets in a stable order. Include timestamps, revisions,
    # assignees and history, not just the final balances and row counts.
    snapshot = "SELECT jsonb_build_array(" + ", ".join(
        "(SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) FROM " + table + " t)"
        for table in tables
    ) + ");"
    before = query(source, snapshot)
    dump = run("pg_dump", "-U", "postgres", "-Fc", source)
    run("createdb", "-U", "postgres", target)
    run("pg_restore", "-U", "postgres", "--single-transaction", "-d", target, data=dump)
    if before != query(target, snapshot):
        raise RuntimeError("Restored management records differ from the original fixture")
    access = (f"has_function_privilege('service_role','{fn}','EXECUTE') AND "
              f"NOT has_function_privilege('anon','{fn}','EXECUTE') AND "
              f"NOT has_function_privilege('authenticated','{fn}','EXECUTE')")
    if query(target, f"SELECT ({check}) AND ({access})").strip() != b"t":
        raise RuntimeError("Restored records or service permissions failed verification")
    print("PASS: restored and verified", source, *tables)


verify("produce_qa", ["farms", "profiles", "items", "produce_balances", "produce_movements"],
       "public.record_produce_movement(uuid,uuid,uuid,uuid,text,text,numeric,text,integer)",
       """EXISTS (SELECT FROM produce_movements WHERE action='waste') AND
          NOT EXISTS (SELECT FROM produce_balances b WHERE NOT EXISTS
            (SELECT FROM produce_movements m WHERE m.item_id=b.item_id AND m.unit=b.unit
             AND m.revision=b.revision AND m.after_qty=b.amount)) AND
          (SELECT relrowsecurity FROM pg_class WHERE oid='public.produce_movements'::regclass)""")
# Exercise the management settings and both sowing versions on synthetic data.
query("sowing_qa", """
  INSERT INTO farm_settings(farm_id,key,value)
  SELECT f.farm_id,s.key,s.payload::text
  FROM (SELECT DISTINCT farm_id FROM plantings WHERE farm_id IS NOT NULL LIMIT 1) f
  CROSS JOIN (VALUES
    ('mgmt_weekly_v1_2026-12-21',jsonb_build_object('start','2026-12-21','totals',jsonb_build_object('deliveries',2))),
    ('irrigation_zones_v1','[{"name":"Trial","rate":0.5}]'::jsonb),
    ('ops_soil_v1_example','{"row":"1-regular-1","ph":6.4}'::jsonb),
    ('greenhouse_racks','[{"shelves":3,"trays":4,"dark":1}]'::jsonb),
    ('seed-packet-v1:example','{"seeds":50,"days":7}'::jsonb)
  ) AS s(key,payload)
""")
verify("sowing_qa", ["profiles", "items", "plantings", "farm_tasks", "farm_settings", "microgreen_crops"],
       "public.approve_sowing_plan_v1(jsonb)",
       """EXISTS (SELECT FROM farm_tasks t JOIN plantings p ON p.id=t.planting_id
           WHERE t.assigned_to=ANY(p.task_assignee_ids) AND t.status='open') AND
          EXISTS (SELECT FROM farm_tasks t JOIN microgreen_crops c ON t.microgreen_crop_id=c.id) AND
          EXISTS (SELECT FROM farm_settings WHERE key='mgmt_weekly_v1_2026-12-21'
            AND value::jsonb #>> '{totals,deliveries}'='2') AND
          EXISTS (SELECT FROM plantings WHERE quantity_unit='plants' AND quantity=18 AND bed_feet=9) AND
          has_function_privilege('service_role','public.approve_sowing_plan_v2(jsonb)','EXECUTE') AND
          NOT has_function_privilege('anon','public.approve_sowing_plan_v2(jsonb)','EXECUTE') AND
          NOT has_function_privilege('authenticated','public.approve_sowing_plan_v2(jsonb)','EXECUTE')""")
print("PASS: recovered management settings, transplant counts and both approval permissions")


# Use a separate blank database for the task/seed/tray integration tests.
subprocess.run(["createdb", "growing_qa"], check=True)
subprocess.run(["psql", "-X", "-d", "growing_qa", "-v", "ON_ERROR_STOP=1",
                "-f", "tests/qa/growing-integrity.sql"], check=True)
