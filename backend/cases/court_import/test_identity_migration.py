from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase


class HistoricalIdentityMigrationTests(TransactionTestCase):
    def test_existing_duplicate_groups_are_reserved_without_altering_cases(self):
        executor = MigrationExecutor(connection)
        executor.migrate([('cases', '0021_court_import_session')])
        try:
            old = executor.loader.project_state([('cases', '0021_court_import_session')]).apps
            Firm = old.get_model('firms', 'Firm')
            Client = old.get_model('clients', 'Client')
            Case = old.get_model('cases', 'Case')
            firm = Firm.objects.create(firm_name='Synthetic migration firm', firm_code='SYN-MIGRATION')
            client = Client.objects.create(firm=firm, first_name='Synthetic', last_name='Migration Client')
            a = Case.objects.create(firm=firm, client=client, case_type='WA', case_number='MANUAL-A', cnr_number='ODHC010611802025')
            b = Case.objects.create(firm=firm, client=client, case_type='WA', case_number='MANUAL-B', cnr_number='odhc-01 0611802025')
            expected = list(Case.objects.order_by('pk').values_list('pk', 'cnr_number', 'case_number'))
            MigrationExecutor(connection).migrate([('cases', '0023_court_identity_backfill_and_guard')])
            from cases.models import Case as CurrentCase, CaseCourtIdentity
            self.assertEqual(list(CurrentCase.objects.order_by('pk').values_list('pk', 'cnr_number', 'case_number')), expected)
            claim = CaseCourtIdentity.objects.get(firm_id=firm.pk, cnr='ODHC010611802025')
            self.assertIsNone(claim.case_id)
            self.assertEqual(claim.legacy_conflict_count, 2)
            current = CurrentCase.objects.get(pk=a.pk)
            current.description = 'Unrelated manual edit is still allowed'
            current.save(update_fields=['description'])
            self.assertEqual(CurrentCase.objects.count(), 2)
        finally:
            executor = MigrationExecutor(connection)
            executor.migrate(executor.loader.graph.leaf_nodes())
