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
            executor = MigrationExecutor(connection)
            executor.migrate(executor.loader.graph.leaf_nodes())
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

    def test_case_creator_and_authorized_existing_shares_migrate_from_history(self):
        executor = MigrationExecutor(connection)
        targets = [target for target in executor.loader.graph.leaf_nodes() if target[0] not in ('cases', 'documents')]
        targets += [('cases', '0024_court_refresh'), ('documents', '0028_shared_version_history')]
        executor.migrate(targets)
        try:
            state = executor.loader.project_state(targets).apps
            Firm = state.get_model('firms', 'Firm')
            User = state.get_model('accounts', 'CustomUser')
            Client = state.get_model('clients', 'Client')
            Case = state.get_model('cases', 'Case')
            Activity = state.get_model('cases', 'CaseActivity')
            Share = state.get_model('documents', 'PdfAnnotationShare')
            firm = Firm.objects.create(firm_name='Synthetic Ownership Firm', firm_code='SYN-CASE-OWNER')
            owner = User.objects.create(username='synthetic-migration-owner', email='owner@example.test', phone_number='9000000451', user_type='super_admin', firm=firm)
            advocate = User.objects.create(username='synthetic-migration-advocate', email='advocate@example.test', phone_number='9000000452', user_type='advocate', firm=firm)
            client = Client.objects.create(first_name='Synthetic', last_name='Client', firm=firm)
            case = Case.objects.create(firm=firm, client=client, assigned_advocate=advocate, case_title='Synthetic case')
            Activity.objects.create(case=case, performed_by=owner, activity_type='case_created', description='Case created by Synthetic Owner (Super Admin (Firm Owner))')
            authorized = Share.objects.create(case=case, shared_by=owner, document_identifier=f'doc-master-{case.pk}', document_title='Master PDF', file_name='owner.pdf')
            unauthorized = Share.objects.create(case=case, shared_by=advocate, document_identifier=f'doc-master-{case.pk}', document_title='Other draft', file_name='other.pdf')
            executor = MigrationExecutor(connection)
            executor.migrate(executor.loader.graph.leaf_nodes())
            from cases.models import Case as CurrentCase
            from documents.models_annotation_shares import PdfAnnotationShare
            current = CurrentCase.objects.get(pk=case.pk)
            self.assertEqual(current.created_by_id, owner.pk)
            self.assertEqual(current.creator_role, 'super_admin')
            self.assertEqual(current.assigned_advocate_id, advocate.pk)
            self.assertTrue(PdfAnnotationShare.objects.get(pk=authorized.pk).case_access_authorized)
            self.assertFalse(PdfAnnotationShare.objects.get(pk=unauthorized.pk).case_access_authorized)
        finally:
            executor = MigrationExecutor(connection)
            executor.migrate(executor.loader.graph.leaf_nodes())
