BEGIN;

REVOKE ALL ON FUNCTION public.admin_change_placement_status(uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_change_placement_status(uuid, uuid, text, text, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.admin_change_placement_supervisor(uuid, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_change_placement_supervisor(uuid, uuid, uuid, text, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.admin_dashboard_metrics(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_dashboard_metrics(uuid)
  TO service_role;

DO $$
DECLARE
  function_signature text;
  function_oid oid;
  function_signatures text[] := ARRAY[
    'public.admin_change_placement_status(uuid,uuid,text,text,text)',
    'public.admin_change_placement_supervisor(uuid,uuid,uuid,text,text)',
    'public.admin_dashboard_metrics(uuid)'
  ];
BEGIN
  FOREACH function_signature IN ARRAY function_signatures LOOP
    function_oid := to_regprocedure(function_signature)::oid;
    IF function_oid IS NULL THEN
      RAISE EXCEPTION 'Required administrative RPC is missing: %', function_signature;
    END IF;

    IF has_function_privilege('anon', function_oid, 'EXECUTE')
      OR has_function_privilege('authenticated', function_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Administrative RPC remains executable by an untrusted API role: %', function_signature;
    END IF;

    IF NOT has_function_privilege('service_role', function_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Server-side service_role lost required RPC execution: %', function_signature;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
      WHERE p.oid = function_oid
        AND acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    ) THEN
      RAISE EXCEPTION 'Administrative RPC still grants EXECUTE to PUBLIC: %', function_signature;
    END IF;
  END LOOP;
END;
$$;

COMMIT;
