from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone

from cases.court_import.models import CourtImportSession


class Command(BaseCommand):
    help = 'Delete expired/cancelled court preview sessions, never cases or hearings.'

    def handle(self, *args, **options):
        count, _ = CourtImportSession.objects.exclude(state='confirmed').filter(
            Q(expires_at__lte=timezone.now()) | Q(state__in=['cancelled', 'expired']),
        ).delete()
        self.stdout.write('Deleted court preview sessions: {}'.format(count))
