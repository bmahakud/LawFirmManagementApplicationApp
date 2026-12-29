from unittest.mock import patch
from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from accounts.models import CustomUser
from clients.models import Client, Lead
from clients.views import LeadViewSet
from cases.models import Case
from cases.serializers import CaseSerializer
from firms.models import Firm


class CRMCaseMetadataTests(TestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Synthetic metadata firm', firm_code='META-TEST')
        self.user = CustomUser.objects.create_user(username='metadata-test', user_type='advocate', firm=self.firm)
        self.client_record = Client.objects.create(firm=self.firm, first_name='Synthetic', last_name='Client')
        self.lead = Lead.objects.create(firm=self.firm, client=self.client_record, assigned_advocate=self.user,
                                        title='Synthetic matter', case_type='Civil')

    def convert(self, data):
        request = APIRequestFactory().post('/synthetic/convert/', data, format='json')
        force_authenticate(request, self.user)
        with patch.object(LeadViewSet, 'get_object', return_value=self.lead):
            return LeadViewSet.as_view({'post': 'convert'})(request, pk=self.lead.pk)

    def test_supplied_metadata_matches_manual_case(self):
        values = dict(case_type='Civil', court_name='Synthetic Court', filing_date='2026-12-29',
                      next_hearing_date='2027-01-05', case_year='2026', advocate_ref_no='REF-001',
                      filing_stage='registered', registered_case_no='Civil/001/2026', representing='petitioner',
                      judge_name='Synthetic Judge', district='Cuttack', state='Odisha', priority='high')
        response = self.convert(values)
        self.assertEqual(response.status_code, 201, response.data)
        crm_case = Case.objects.get(pk=response.data['case_id'])
        serializer = CaseSerializer(data=values, partial=True)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        manual_case = serializer.save(firm=self.firm, client=self.client_record)
        for field in values:
            self.assertEqual(getattr(crm_case, field), getattr(manual_case, field), field)
        for field in ('case_number', 'case_no', 'is_registered', 'registration_number'):
            self.assertEqual(getattr(crm_case, field), getattr(manual_case, field), field)

    def test_invalid_metadata_does_not_convert_lead(self):
        response = self.convert({'filing_date': 'not-a-date', 'filing_stage': 'unknown'})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Case.objects.exists())
        self.lead.refresh_from_db()
        self.assertIsNone(self.lead.converted_case_id)

    def test_crm_can_defer_court_details_without_inventing_numbers(self):
        response = self.convert({})
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get(pk=response.data['case_id'])
        self.assertIsNone(case.filing_date)
        self.assertFalse(case.is_registered)
        self.assertEqual(case.filing_stage, 'filing')
        self.assertEqual(case.stage, 'case_filing')
        self.assertFalse(case.registration_number)
