from types import SimpleNamespace
from django.test import SimpleTestCase
from .serializers import CustomUserSerializer


class AdvocateClassificationTests(SimpleTestCase):
    def user(self, firm=None, memberships=(), role='advocate'):
        return SimpleNamespace(user_type=role, firm=firm, firm_id=firm.id if firm else None,
                               firm_memberships=SimpleNamespace(all=lambda: memberships))

    def test_solo_and_later_firm_membership(self):
        serializer = CustomUserSerializer()
        user = self.user()
        self.assertEqual(serializer.get_advocate_type(user), 'solo_advocate')
        self.assertEqual(serializer.get_associated_firms(user), [])
        firm = SimpleNamespace(id='firm-1', firm_name='Example Firm')
        membership = SimpleNamespace(is_active=True, firm_id=firm.id, firm=firm)
        user.firm_memberships = SimpleNamespace(all=lambda: [membership])
        self.assertEqual(serializer.get_advocate_type(user), 'law_firm_advocate')
        self.assertEqual(serializer.get_associated_firms(user), [{'id': 'firm-1', 'name': 'Example Firm'}])

    def test_direct_firm_multiple_memberships_and_inactive_membership(self):
        serializer = CustomUserSerializer()
        first = SimpleNamespace(id='1', firm_name='First')
        second = SimpleNamespace(id='2', firm_name='Second')
        memberships = [SimpleNamespace(is_active=True, firm_id=f.id, firm=f) for f in [first, second]]
        self.assertEqual(len(serializer.get_associated_firms(self.user(first, memberships))), 2)
        memberships[0].is_active = False
        self.assertTrue(serializer.get_is_solo_advocate(self.user(memberships=memberships[:1])))
        self.assertFalse(serializer.get_is_solo_advocate(self.user(role='client')))
