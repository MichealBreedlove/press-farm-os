-- Keep the previous view available to old deployments.
create or replace view public.report_item_measures with (security_invoker = true) as
select di.item_id, i.name, i.category,
       upper(btrim(di.unit::text)) as unit_type, coalesce(btrim(di.size_label), '') as size_label,
       sum(di.line_total) as total_revenue, sum(di.quantity) as total_qty
from public.delivery_items di join public.items i on i.id = di.item_id
group by di.item_id, i.name, i.category, upper(btrim(di.unit::text)), coalesce(btrim(di.size_label), '');
revoke all on public.report_item_measures from public, anon, authenticated;
grant select on public.report_item_measures to service_role;
