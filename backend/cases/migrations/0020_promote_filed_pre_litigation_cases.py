from django.db import migrations


def promote_filed_cases(apps, schema_editor):
    Case = apps.get_model('cases', 'Case')
    Case.objects.using(schema_editor.connection.alias).filter(
        category='pre_litigation',
        filing_stage__in=('checking', 'registered'),
    ).update(category='court_case')


class Migration(migrations.Migration):
    dependencies = [('cases', '0019_alter_case_is_registered')]

    operations = [
        migrations.RunPython(promote_filed_cases, migrations.RunPython.noop),
    ]
