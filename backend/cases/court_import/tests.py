"""Offline synthetic fixtures only. No Django setup, database or provider calls."""

from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from . import normalize_cnr, preview_case_text


FIXTURES = Path(__file__).parent / "fixtures"


class PreviewTests(TestCase):
    def setUp(self):
        self.wa = (FIXTURES / "synthetic_wa.txt").read_text()
        self.wpc = (FIXTURES / "synthetic_wpc.txt").read_text()
        # Any accidental network socket creation during parsing fails the tests.
        self.network = patch("socket.socket", side_effect=AssertionError("Offline tests forbid networking"))
        self.network.start()
        self.addCleanup(self.network.stop)

    def wa_preview(self, text=None, **kwargs):
        return preview_case_text(self.wa if text is None else text,
                                 expected_cnr="ODHC010611802025", **kwargs)

    def test_supplied_cnr_fixture(self):
        result = self.wa_preview()
        self.assertTrue(result["accepted"])
        self.assertEqual(result["source_mode"], "pasted_plain_text")
        self.assertEqual(result["identifiers"]["case_number"], "1502")
        self.assertEqual(result["hearing_dates"]["next_hearing_date"], "2027-01-20")

    def test_supplied_case_number_fixture(self):
        result = preview_case_text(self.wpc, expected_case_type="WP(C)",
                                   expected_case_number="17826", expected_year="2025")
        self.assertTrue(result["accepted"])
        self.assertEqual(result["identifiers"]["cnr_number"], "ODHC010434472025")

    def test_cnr_normalization(self):
        self.assertEqual(normalize_cnr(" odhc-01 0611802025\t"), "ODHC010611802025")
        self.assertTrue(self.wa_preview(self.wa.replace("ODHC010611802025", "odhc-01 0611802025"))["accepted"])

    def test_invalid_expected_cnrs(self):
        for cnr in ("", "short", "ODHC010611802025X", "ODHC01061180202!", "ＯDHC010611802025", "ODHC01061180202ß"):
            with self.subTest(cnr=cnr), self.assertRaises(ValueError):
                preview_case_text(self.wa, expected_cnr=cnr)

    def test_invalid_source_cnr(self):
        result = self.wa_preview(self.wa.replace("ODHC010611802025", "invalid"))
        self.assertFalse(result["accepted"])
        self.assertIsNone(result["identifiers"]["cnr_number"])

    def test_different_requested_cnr(self):
        self.assertFalse(self.wa_preview(self.wpc)["accepted"])

    def test_two_records(self):
        self.assertFalse(self.wa_preview(self.wa + "\n" + self.wpc)["accepted"])

    def test_two_case_numbers_without_cnrs(self):
        result = preview_case_text("Case Number: WA/1502/2025\nCase Number: WP(C)/17826/2025",
                                   expected_case_type="WA", expected_case_number="1502", expected_year="2025")
        self.assertFalse(result["accepted"])

    def test_repeated_identity_is_conservatively_rejected(self):
        self.assertFalse(self.wa_preview(self.wa + "\nCNR: ODHC010611802025")["accepted"])

    def test_missing_dates_remain_null(self):
        result = self.wa_preview("CNR: ODHC010611802025")
        self.assertTrue(result["accepted"])
        self.assertIsNone(result["hearing_dates"]["next_hearing_date"])
        self.assertIn("hearing_dates.next_hearing_date", result["missing_fields"])

    def test_listing_never_becomes_next_hearing(self):
        result = preview_case_text(self.wpc, expected_cnr="ODHC010434472025")
        self.assertEqual(result["hearing_dates"]["listing_date"], "2027-01-21")
        self.assertIsNone(result["hearing_dates"]["next_hearing_date"])

    def test_ambiguous_and_invalid_dates_reject(self):
        for value in ("01/02/2027", "2027-02-30", "tomorrow", "2027-01-20 or 2027-01-21"):
            with self.subTest(date=value):
                result = self.wa_preview(self.wa.replace("2027-01-20", value))
                self.assertFalse(result["accepted"])
                self.assertIsNone(result["hearing_dates"]["next_hearing_date"])

    def test_supported_date_formats(self):
        for value in ("20/01/2027", "20-01-2027", "20 January 2027", "20 Jan 2027"):
            with self.subTest(date=value):
                result = self.wa_preview(self.wa.replace("2027-01-20", value))
                self.assertTrue(result["accepted"])
                self.assertEqual(result["hearing_dates"]["next_hearing_date"], "2027-01-20")

    def test_conflicting_hearing_dates(self):
        result = self.wa_preview(self.wa + "\nNext Hearing Date: 2027-02-20")
        self.assertFalse(result["accepted"])
        self.assertIsNone(result["hearing_dates"]["next_hearing_date"])

    def test_multiple_parties(self):
        result = self.wa_preview()
        self.assertEqual(len(result["parties"]["petitioners"]), 2)
        self.assertEqual(len(preview_case_text(self.wpc, expected_cnr="ODHC010434472025")["parties"]["respondents"]), 2)

    def test_names_are_not_split_on_commas_or_and(self):
        result = self.wa_preview("CNR: ODHC010611802025\nPetitioner: Synthetic Partners, Sons and Co.\nPetitioner: Synthetic Two")
        self.assertEqual(result["parties"]["petitioners"], ["Synthetic Partners, Sons and Co.", "Synthetic Two"])

    def test_unrelated_synthetic_record_and_leading_zeros(self):
        text = "CNR: ZZHC990000012024\nCase Number: TEST/00007/2024\nCourt: Synthetic Test Court"
        result = preview_case_text(text, expected_case_type="test", expected_case_number="00007", expected_year="2024")
        self.assertTrue(result["accepted"])
        self.assertEqual(result["identifiers"]["case_number"], "00007")
        self.assertFalse(self.wa_preview(text)["accepted"])
        self.assertFalse(preview_case_text(text, expected_case_type="TEST", expected_case_number="7", expected_year="2024")["accepted"])

    def test_separately_labelled_case_identifiers(self):
        result = preview_case_text("Case Type: wp (c)\nCase Number: 00005\nYear: 2025",
                                   expected_case_type="WP(C)", expected_case_number="00005", expected_year="2025")
        self.assertTrue(result["accepted"])

    def test_conflicting_separate_case_type(self):
        self.assertFalse(self.wa_preview(self.wa + "\nCase Type: OTHER")["accepted"])

    def test_expected_values_do_not_fill_missing_fields(self):
        result = self.wa_preview("Case Number: WA/1502/2025")
        self.assertFalse(result["accepted"])
        self.assertIsNone(result["identifiers"]["cnr_number"])

    def test_both_expected_identifiers_are_checked(self):
        result = self.wa_preview(expected_case_type="WA", expected_case_number="1503", expected_year="2025")
        self.assertFalse(result["accepted"])

    def test_unlabelled_prose_is_not_extracted(self):
        result = self.wa_preview("CNR: ODHC010611802025\nNext hearing might be 2027-01-20\nUnknown label: Pending")
        self.assertIsNone(result["hearing_dates"]["next_hearing_date"])
        self.assertIsNone(result["status"]["case_status"])
        self.assertIsNone(result["parties"]["petitioners"])

    def test_html_rejected(self):
        self.assertFalse(self.wa_preview("<html>" + self.wa + "</html>")["accepted"])

    def test_empty_and_oversized_paste(self):
        self.assertFalse(self.wa_preview("")["accepted"])
        with self.assertRaises(ValueError):
            self.wa_preview("x" * 100001)

    def test_incomplete_expected_identity(self):
        for kwargs in ({}, {"expected_case_type": "WA"}, {"expected_case_type": "WA", "expected_case_number": 1502, "expected_year": "2025"}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                preview_case_text(self.wa, **kwargs)

    def test_remaining_labelled_fields_and_unknowns(self):
        text = self.wa + "\n" + "\n".join([
            "Filing Number: 00012/2025", "Filing Date: 2025-01-20",
            "Registration Number: 00015/2025", "Registration Date: 2025-02-20",
            "Diary Number: 00002", "Judges: Synthetic Judge One; Synthetic Judge Two",
            "Respondent Advocates: Synthetic Counsel One; Synthetic Counsel Two",
            "Acts: Synthetic Act", "Sections: 1; 2",
        ])
        result = self.wa_preview(text)
        self.assertTrue(result["accepted"])
        self.assertEqual(result["identifiers"]["filing_number"], "00012/2025")
        self.assertEqual(result["identifiers"]["diary_number"], "00002")
        self.assertEqual(result["identifiers"]["registration_date"], "2025-02-20")
        self.assertEqual(len(result["court"]["judges"]), 2)
        self.assertEqual(len(result["parties"]["respondent_advocates"]), 2)
        self.assertEqual(result["provisions"]["acts"], "Synthetic Act")

    def test_blank_source_values_stay_unknown(self):
        result = self.wa_preview("CNR: ODHC010611802025\nNext Hearing Date: N/A\nPetitioner: --")
        self.assertTrue(result["accepted"])
        self.assertIsNone(result["parties"]["petitioners"])
        self.assertIsNone(result["hearing_dates"]["next_hearing_date"])

    def test_dates_out_of_order_reject(self):
        self.assertFalse(self.wa_preview(self.wa.replace("2027-01-20", "2026-01-20"))["accepted"])

    def test_preview_is_json_serializable(self):
        import json
        result = self.wa_preview()
        self.assertEqual(json.loads(json.dumps(result)), result)
