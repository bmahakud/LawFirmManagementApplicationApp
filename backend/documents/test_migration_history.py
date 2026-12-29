from django.db.migrations.loader import MigrationLoader
from django.test import SimpleTestCase


class ProductionMigrationHistoryTests(SimpleTestCase):
    def test_followup_only_restores_missing_document_choices(self):
        loader = MigrationLoader(None)
        parent = ('documents', '0030_merge_20261222_0940')
        target = ('documents', '0031_alter_userdocument_document_type')
        before = loader.project_state([parent]).apps.get_model('documents', 'UserDocument')._meta.get_field('document_type')
        after = loader.project_state([target]).apps.get_model('documents', 'UserDocument')._meta.get_field('document_type')
        before_options = before.deconstruct()[3]
        after_options = after.deconstruct()[3]
        old_choices = before_options.pop('choices')
        new_choices = after_options.pop('choices')
        self.assertEqual(before_options, after_options)
        self.assertEqual(set(new_choices) - set(old_choices), {
            ('personalized_document', 'Personalized Document'), ('court_form', 'Court Form'),
        })
        self.assertFalse(set(old_choices) - set(new_choices))
        self.assertEqual(loader.graph.leaf_nodes('documents'), [target])
