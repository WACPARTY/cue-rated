-- Keep the booking functions compatible with pgcrypto installed in the extensions schema.
-- The functions intentionally keep their restricted public search_path; qualify the crypto call.
do $$
declare
  fn record;
  def text;
begin
  for fn in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('reserve_seats', 'create_section_order')
      and p.prokind = 'f'
  loop
    def := pg_get_functiondef(fn.oid);
    if position('gen_random_bytes' in def) > 0
       and position('extensions.gen_random_bytes' in def) = 0 then
      def := replace(def, 'gen_random_bytes(', 'extensions.gen_random_bytes(');
      execute def;
    end if;
  end loop;
end $$;
