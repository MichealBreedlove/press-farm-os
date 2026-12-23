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
verify("sowing_qa", ["profiles", "items", "plantings", "farm_tasks", "farm_settings", "microgreen_crops"],
       "public.approve_sowing_plan_v1(jsonb)",
       """EXISTS (SELECT FROM farm_tasks t JOIN plantings p ON p.id=t.planting_id
           WHERE t.assigned_to=ANY(p.task_assignee_ids) AND t.status='open') AND
          EXISTS (SELECT FROM farm_tasks t JOIN microgreen_crops c ON t.microgreen_crop_id=c.id)""")
