-- National Newsroom Editors: people who may use the National Newsroom tool,
-- which edits, saves, publishes and deletes the stories marked Display on
-- National in Zesty. A third tool grant beside current_disasters (0213) and
-- theater_images (0214); nothing else about tool grants changes.
ALTER TABLE public.tool_grants DROP CONSTRAINT tool_grants_tool_check;
ALTER TABLE public.tool_grants ADD CONSTRAINT tool_grants_tool_check
  CHECK (tool IN ('current_disasters','theater_images','national_newsroom'));

-- As in 0214, accepting the new tool name.
CREATE OR REPLACE FUNCTION app.set_tool_grant(p_user_id uuid,p_expected_revision bigint,p_tool text,p_enabled boolean)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE actor uuid; head RECORD; result bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('cms-people',0));
  actor:=app.require_actor();
  IF NOT app.is_super_admin() THEN RAISE EXCEPTION 'only a super admin may manage people' USING ERRCODE='CMS02'; END IF;
  IF COALESCE(p_tool,'') NOT IN ('current_disasters','theater_images','national_newsroom') OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'choose a known tool' USING ERRCODE='CMS04';
  END IF;
  SELECT * INTO head FROM public.app_users WHERE id=p_user_id FOR UPDATE;
  IF head IS NULL THEN RAISE EXCEPTION 'no such user' USING ERRCODE='CMS03'; END IF;
  IF head.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'this account changed; reload its current access before saving' USING ERRCODE='CMS01',DETAIL=head.revision::text;
  END IF;
  IF p_enabled THEN
    INSERT INTO public.tool_grants(user_id,tool) VALUES(p_user_id,p_tool) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.tool_grants WHERE user_id=p_user_id AND tool=p_tool;
  END IF;
  SELECT revision INTO result FROM public.app_users WHERE id=p_user_id;
  PERFORM app.write_audit(NULL,'user',actor,'tool_grant.set','app_user',p_user_id,NULL,NULL,
    jsonb_build_object('tool',p_tool,'enabled',p_enabled));
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION app.set_tool_grant(uuid,bigint,text,boolean) FROM PUBLIC;
ALTER FUNCTION app.set_tool_grant(uuid,bigint,text,boolean) OWNER TO cms_migration_owner;
GRANT EXECUTE ON FUNCTION app.set_tool_grant(uuid,bigint,text,boolean) TO cms_authenticated_user;

-- As in 0214, accepting the new tool name.
CREATE OR REPLACE FUNCTION app.add_tool_person(p_email text,p_name text,p_tool text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE actor uuid; target uuid; clean_email text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('cms-people',0));
  actor:=app.require_actor();
  IF NOT app.is_super_admin() THEN
    RAISE EXCEPTION 'only a super admin may add people' USING ERRCODE='CMS02';
  END IF;
  IF COALESCE(p_tool,'') NOT IN ('current_disasters','theater_images','national_newsroom') THEN
    RAISE EXCEPTION 'choose a known tool' USING ERRCODE='CMS04';
  END IF;
  clean_email:=lower(btrim(COALESCE(p_email,'')));
  IF char_length(clean_email)>254 OR clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR char_length(btrim(COALESCE(p_name,''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'enter a name and valid email address' USING ERRCODE='CMS04';
  END IF;
  IF EXISTS(SELECT 1 FROM public.app_users WHERE email=clean_email) THEN
    RAISE EXCEPTION 'this person already has an account; edit their access' USING ERRCODE='CMS04';
  END IF;
  target:=app.provision_user(clean_email,btrim(p_name));
  INSERT INTO public.tool_grants(user_id,tool) VALUES(target,p_tool);
  PERFORM app.write_audit(NULL,'user',actor,'user.add','app_user',target,NULL,NULL,
    jsonb_build_object('tools',jsonb_build_array(p_tool),'invitation_sent',false));
  RETURN target;
END $$;
REVOKE ALL ON FUNCTION app.add_tool_person(text,text,text) FROM PUBLIC;
ALTER FUNCTION app.add_tool_person(text,text,text) OWNER TO cms_migration_owner;
GRANT EXECUTE ON FUNCTION app.add_tool_person(text,text,text) TO cms_authenticated_user;
