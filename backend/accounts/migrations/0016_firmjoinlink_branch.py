from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('accounts', '0015_alter_globalconfiguration_trial_period_days'),
        ('firms', '0003_add_logo_registration_practice_areas'),
    ]

    operations = [
        migrations.AddField(
            model_name='firmjoinlink',
            name='branch',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE,
                                    related_name='join_links', to='firms.branch'),
        ),
    ]
