-- Internal helpers and trigger functions must not be callable through the API
-- (otherwise any signed-in user could forge audit-log entries).
revoke execute on function public.log_audit(text, text, text, jsonb) from authenticated, anon, public;
revoke execute on function public.handle_new_user() from authenticated, anon, public;
revoke execute on function public.audit_products() from authenticated, anon, public;
revoke execute on function public.audit_costs() from authenticated, anon, public;
revoke execute on function public.set_variant_barcode() from authenticated, anon, public;
revoke execute on function public.variant_initial_stock() from authenticated, anon, public;
revoke execute on function public.protect_product_code() from authenticated, anon, public;
alter function public.protect_product_code() set search_path = public;
