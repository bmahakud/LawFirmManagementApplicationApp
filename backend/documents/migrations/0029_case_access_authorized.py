from django.db import migrations, models
from django.db.models import F


def authorize_existing_owner_shares(apps, schema_editor):
    Share = apps.get_model('documents', 'PdfAnnotationShare')
    # Preserve recorded versions and recipients. Only grants issued by the
    # identified case creator are effective until that creator reviews access.
    Share.objects.filter(shared_by_id=F('case__created_by_id')).update(case_access_authorized=True)


class Migration(migrations.Migration):
    dependencies = [('cases', '0025_case_creator'), ('documents', '0028_shared_version_history')]
    operations = [
        migrations.AddField(model_name='pdfannotationshare', name='case_access_authorized', field=models.BooleanField(default=False, editable=False)),
        migrations.RunPython(authorize_existing_owner_shares, migrations.RunPython.noop),
    ]
