from types import SimpleNamespace
from django.test import SimpleTestCase
from accounts.models import CustomUser
from .serializers import FirmSerializer


class FirmOwnerDetailsTests(SimpleTestCase):
    def firm(self, users=(), memberships=()):
        return SimpleNamespace(users=SimpleNamespace(all=lambda: users),
                               firm_members=SimpleNamespace(all=lambda: memberships))

    def owner(self, **kwargs):
        return CustomUser(username='owner', first_name='Firm', last_name='Owner',
                          email='owner@example.test', user_type='super_admin', **kwargs)

    def test_direct_owner_is_returned(self):
        owner = self.owner()
        result = FirmSerializer().get_super_admin_details(self.firm(users=[owner]))
        self.assertEqual(result['email'], owner.email)
        self.assertEqual(result['user_type'], 'super_admin')

    def test_membership_owner_is_returned_without_direct_firm(self):
        owner = self.owner()
        membership = SimpleNamespace(user=owner, user_type='super_admin', is_active=True)
        result = FirmSerializer().get_super_admin_details(self.firm(memberships=[membership]))
        self.assertEqual(result['email'], owner.email)

    def test_no_owner_and_inactive_membership_return_null(self):
        serializer = FirmSerializer()
        self.assertIsNone(serializer.get_super_admin_details(self.firm()))
        membership = SimpleNamespace(user=self.owner(), user_type='super_admin', is_active=False)
        self.assertIsNone(serializer.get_super_admin_details(self.firm(memberships=[membership])))

    def test_ordinary_admin_is_not_a_firm_owner(self):
        admin = CustomUser(username='admin', user_type='admin')
        self.assertIsNone(FirmSerializer().get_super_admin_details(self.firm(users=[admin])))

    def test_response_field_is_declared(self):
        self.assertIn('super_admin_details', FirmSerializer().fields)
