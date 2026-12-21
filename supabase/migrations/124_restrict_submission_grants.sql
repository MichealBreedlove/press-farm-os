-- Supabase can grant anon privileges directly via default privileges.
-- Keep the new ordering RPC and receipts restricted to authenticated users.
REVOKE ALL ON FUNCTION public.submit_kitchen_order_v2(uuid,date,text,jsonb,text,uuid,timestamptz) FROM anon;
REVOKE ALL ON TABLE public.order_submission_receipts FROM anon;
