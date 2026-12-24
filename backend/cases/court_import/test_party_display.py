"""Complete imported party names: synthetic records only."""
from types import SimpleNamespace
from django.test import SimpleTestCase
from .party_display import complete_names, case_party_details

NAMES = [f'Synthetic Respondent {i:02d}, Office of Example District' for i in range(1, 13)]
FULL = '; '.join(NAMES)


def synthetic_case(**overrides):
    return SimpleNamespace(**{
        'court_imported': True,
        'petitioner_name': 'Synthetic Petitioner',
        'respondent_name': FULL[:254] + '…',
        'opposing_counsel': 'Synthetic Counsel',
        'representing': 'petitioner',
        'court_import_provenance': SimpleNamespace(latest_court_fields=None, original_court_fields={'parties': {'petitioners': ['Synthetic Petitioner'], 'respondents': NAMES, 'respondent_advocates': ['Synthetic Counsel']}}),
        **overrides,
    })


class CompletePartyDisplayTests(SimpleTestCase):
    def test_abbreviated_import_summary_expands_to_every_name(self):
        self.assertEqual(case_party_details(synthetic_case())['respondents'], NAMES)

    def test_manual_edit_is_preserved(self):
        case = synthetic_case(respondent_name='Manually corrected respondent')
        self.assertEqual(case_party_details(case)['respondents'], ['Manually corrected respondent'])

    def test_manual_case_never_uses_court_provenance(self):
        case = synthetic_case(court_imported=False, respondent_name='Manual respondent')
        self.assertEqual(case_party_details(case)['respondents'], ['Manual respondent'])

    def test_blank_and_missing_provenance_are_safe(self):
        self.assertEqual(complete_names(synthetic_case(), 'respondents', ''), NAMES)
        self.assertEqual(case_party_details(synthetic_case(court_import_provenance=None))['respondents'], [FULL[:254] + '…'])

    def test_latest_record_used_when_current_summary_matches(self):
        case = synthetic_case()
        new_names = NAMES + ['Synthetic newly added respondent']
        case.court_import_provenance.latest_court_fields = {'parties': {'respondents': new_names}}
        self.assertEqual(case_party_details(case)['respondents'], new_names)

    def test_all_counsel_names_and_representation_side_are_preserved(self):
        case = synthetic_case(opposing_counsel=FULL[:254] + '…')
        case.court_import_provenance.original_court_fields['parties']['respondent_advocates'] = NAMES
        self.assertEqual(case_party_details(case)['opposing_counsel'], NAMES)

    def test_form_restores_saved_abbreviation_but_preserves_explicit_manual_names(self):
        from documents.services.court_form_html_engine import render_form_html
        case = synthetic_case(client=None, assigned_advocate=None, firm=None)
        form = SimpleNamespace(case=case, client=None)
        result = render_form_html('Inspection Form', {'defendant_name': FULL[:254] + '…'}, is_edit_mode=False, form_obj=form)
        self.assertIn(FULL, result)
        self.assertNotIn(FULL[:254] + '…', result)
        manual = render_form_html('Inspection Form', {'defendant_name': 'Manual form respondent'}, is_edit_mode=False, form_obj=form)
        self.assertIn('Manual form respondent', manual)
        self.assertNotIn(FULL, manual)
