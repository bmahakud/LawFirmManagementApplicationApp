"""Aggregate-only pre-migration audit. Never prints court IDs or tenant records."""
import json
from collections import Counter
from django.core.management.base import BaseCommand
from cases.models import Case
from cases.court_import.parser import normalize_cnr


class Command(BaseCommand):
    help = 'Read-only aggregate counts of canonical CNR collisions and malformed legacy values.'

    def handle(self, *args, **options):
        groups = Counter()
        malformed = unscoped = 0
        for firm, solo, raw in Case.objects.exclude(cnr_number__isnull=True).exclude(cnr_number='').values_list('firm_id', 'solo_advocate_id', 'cnr_number').iterator():
            try:
                cnr = normalize_cnr(raw)
            except ValueError:
                malformed += 1
                continue
            if not firm and not solo:
                unscoped += 1
                continue
            groups[(firm, None if firm else solo, cnr)] += 1
        self.stdout.write(json.dumps({'valid_scoped_cnr_rows': sum(groups.values()),
            'duplicate_groups': sum(value > 1 for value in groups.values()),
            'rows_in_duplicate_groups': sum(value for value in groups.values() if value > 1),
            'invalid_cnr_rows': malformed, 'unscoped_cnr_rows': unscoped}))
