"""Preserve legacy collisions as blocked identities, never merge/delete cases."""
import re
from django.db import migrations


def backfill_and_guard(apps, schema_editor):
    Case = apps.get_model('cases', 'Case')
    Identity = apps.get_model('cases', 'CaseCourtIdentity')
    alias = schema_editor.connection.alias
    if schema_editor.connection.vendor == 'postgresql':
        schema_editor.execute('LOCK TABLE cases_case IN SHARE ROW EXCLUSIVE MODE')
    groups = {}
    for pk, firm, solo, raw in Case.objects.using(alias).values_list('pk', 'firm_id', 'solo_advocate_id', 'cnr_number').iterator():
        if not raw or not re.fullmatch(r'[A-Za-z0-9 \t\r\n\f\v-]+', raw):
            continue
        cnr = re.sub(r'[\s-]', '', raw, flags=re.ASCII).upper()
        if not re.fullmatch('[A-Z0-9]{16}', cnr) or (not firm and not solo):
            continue
        key = (firm, None if firm else solo, cnr)
        first, count = groups.get(key, (pk, 0))
        groups[key] = (first, count + 1)
    for (firm, solo, cnr), (first, count) in groups.items():
        Identity.objects.using(alias).update_or_create(firm_id=firm, solo_owner_id=solo, cnr=cnr,
            defaults={'case_id': first if count == 1 else None, 'legacy_conflict_count': count if count > 1 else 0})
    if schema_editor.connection.vendor == 'postgresql':
        schema_editor.execute(SQL)


SQL = r"""
CREATE OR REPLACE FUNCTION antlegal_canonical_cnr(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE canonical text;
BEGIN
  IF raw !~ ('^[A-Za-z0-9 ' || chr(9)||chr(10)||chr(13)||chr(12)||chr(11) || '-]+$') THEN RETURN NULL; END IF;
  canonical := upper(translate(raw, ' -' || chr(9)||chr(10)||chr(13)||chr(12)||chr(11), ''));
  IF canonical !~ '^[A-Z0-9]{16}$' THEN RETURN NULL; END IF;
  RETURN canonical;
END $$;
CREATE OR REPLACE FUNCTION antlegal_guard_case_cnr() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE canonical text; current_owner uuid; owner_id uuid;
BEGIN
  canonical := antlegal_canonical_cnr(NEW.cnr_number);
  IF TG_OP = 'UPDATE' AND canonical IS NOT DISTINCT FROM antlegal_canonical_cnr(OLD.cnr_number)
     AND NEW.firm_id IS NOT DISTINCT FROM OLD.firm_id
     AND NEW.solo_advocate_id IS NOT DISTINCT FROM OLD.solo_advocate_id THEN RETURN NEW; END IF;
  DELETE FROM cases_casecourtidentity WHERE case_id = NEW.id;
  IF canonical IS NULL OR (NEW.firm_id IS NULL AND NEW.solo_advocate_id IS NULL) THEN RETURN NEW; END IF;
  owner_id := CASE WHEN NEW.firm_id IS NULL THEN NEW.solo_advocate_id ELSE NULL END;
  INSERT INTO cases_casecourtidentity (id, firm_id, solo_owner_id, cnr, case_id, legacy_conflict_count)
    VALUES (NEW.id, NEW.firm_id, owner_id, canonical, NEW.id, 0) ON CONFLICT DO NOTHING;
  SELECT case_id INTO current_owner FROM cases_casecourtidentity
    WHERE cnr = canonical AND firm_id IS NOT DISTINCT FROM NEW.firm_id
      AND solo_owner_id IS NOT DISTINCT FROM owner_id FOR UPDATE;
  IF current_owner IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Court identity is already reserved in this scope'
      USING ERRCODE = '23505', CONSTRAINT = 'court_identity_reserved';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER court_case_cnr_guard AFTER INSERT OR UPDATE OF cnr_number, firm_id, solo_advocate_id
ON cases_case FOR EACH ROW EXECUTE FUNCTION antlegal_guard_case_cnr();
"""


def remove_guard(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        schema_editor.execute('DROP TRIGGER IF EXISTS court_case_cnr_guard ON cases_case; '
                              'DROP FUNCTION IF EXISTS antlegal_guard_case_cnr(); '
                              'DROP FUNCTION IF EXISTS antlegal_canonical_cnr(text);')


class Migration(migrations.Migration):
    dependencies = [('cases', '0022_court_import_confirmation')]
    operations = [migrations.RunPython(backfill_and_guard, remove_guard)]
