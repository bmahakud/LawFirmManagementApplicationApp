from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def backfill_creators(apps, schema_editor):
    Case = apps.get_model('cases', 'Case')
    Activity = apps.get_model('cases', 'CaseActivity')
    User = apps.get_model('accounts', 'CustomUser')
    roles = {'advocate': 'advocate', 'lawyer': 'advocate', 'admin': 'admin', 'firm admin': 'admin',
             'super admin': 'super_admin', 'firm owner': 'super_admin', 'platform owner': 'platform_owner'}
    for case in Case.objects.all().iterator(chunk_size=500):
        activity = Activity.objects.filter(case_id=case.pk, activity_type='case_created').order_by('created_at', 'pk').first()
        if activity:
            if not activity.performed_by_id:
                Case.objects.filter(pk=case.pk).update(creator_role='unknown')
                continue
            label = activity.description.rsplit('(', 1)[-1].rstrip(') ').lower().replace('_', ' ')
            role = roles.get(label) or User.objects.filter(pk=activity.performed_by_id).values_list('user_type', flat=True).first()
            Case.objects.filter(pk=case.pk).update(created_by_id=activity.performed_by_id, creator_role=role or 'unknown')
        else:
            # Legacy solo and assigned-advocate cases have no recorded creation event.
            owner = case.solo_advocate_id or case.assigned_advocate_id
            if owner:
                Case.objects.filter(pk=case.pk).update(created_by_id=owner, creator_role='advocate')


class Migration(migrations.Migration):
    dependencies = [('cases', '0024_court_refresh'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.AddField(model_name='case', name='created_by', field=models.ForeignKey(blank=True, editable=False, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_cases', to=settings.AUTH_USER_MODEL)),
        migrations.AddField(model_name='case', name='creator_role', field=models.CharField(blank=True, default='', editable=False, max_length=20)),
        migrations.RunPython(backfill_creators, migrations.RunPython.noop),
    ]
