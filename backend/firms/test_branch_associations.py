from django.urls import reverse
from rest_framework.test import APITestCase
from accounts.models import CustomUser, UserFirmRole
from firms.models import Firm, Branch


class BranchAssociationTests(APITestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Main Firm', firm_code='MAIN')
        self.other_firm = Firm.objects.create(firm_name='Other Firm', firm_code='OTHER')
        self.branch = Branch.objects.create(firm=self.firm, branch_name='Main Branch')
        self.empty = Branch.objects.create(firm=self.firm, branch_name='Unassigned Branch')
        self.owner = CustomUser.objects.create_user(username='owner', user_type='super_admin', firm=self.firm, phone_number='9000000000')
        self.admin = CustomUser.objects.create_user(username='admin', first_name='Test', last_name='Admin', email='admin@example.test', user_type='admin', firm=self.firm, phone_number='9000000001')
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(branch=self.branch)
        self.client.force_authenticate(self.owner)

    def test_branch_list_and_detail_include_assigned_admin(self):
        response = self.client.get(reverse('branch-list'))
        self.assertEqual(response.status_code, 200, response.data)
        branch = next(item for item in response.data['results'] if item['id'] == str(self.branch.pk))
        self.assertEqual(branch['admin_details']['id'], str(self.admin.pk))
        self.assertEqual(branch['associated_admins'][0]['email'], self.admin.email)
        detail = self.client.get(reverse('branch-detail', args=[self.branch.pk]))
        self.assertEqual(detail.data['associated_admins'], branch['associated_admins'])
        profile = self.client.get(reverse('user-detail', args=[self.admin.pk]))
        membership = next(item for item in profile.data['available_firms'] if str(item['firm']) == str(self.firm.pk))
        self.assertEqual(str(membership['branch']), str(self.branch.pk))

    def test_unassigned_and_inactive_memberships_are_not_reported_as_assigned(self):
        detail = self.client.get(reverse('branch-detail', args=[self.empty.pk]))
        self.assertIsNone(detail.data['admin_details'])
        self.assertEqual(detail.data['associated_admins'], [])
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(is_active=False)
        detail = self.client.get(reverse('branch-detail', args=[self.branch.pk]))
        self.assertEqual(detail.data['associated_admins'], [])

    def test_all_associated_admins_are_returned_and_other_firms_excluded(self):
        second = CustomUser.objects.create_user(username='second', user_type='admin', firm=self.firm, phone_number='9000000002')
        UserFirmRole.objects.filter(user=second, firm=self.firm).update(branch=self.branch)
        other = CustomUser.objects.create_user(username='foreign', user_type='admin', firm=self.other_firm, phone_number='9000000003')
        # A malformed cross-firm mapping must not leak through either endpoint.
        UserFirmRole.objects.filter(user=other, firm=self.other_firm).update(branch=self.branch)
        detail = self.client.get(reverse('branch-detail', args=[self.branch.pk]))
        self.assertEqual({item['id'] for item in detail.data['associated_admins']}, {str(self.admin.pk), str(second.pk)})
        admins = self.client.get(reverse('branch-admins', args=[self.branch.pk]))
        self.assertEqual({item['id'] for item in admins.data['admins']}, {str(self.admin.pk), str(second.pk)})
        foreign_branch = Branch.objects.create(firm=self.other_firm, branch_name='Private Branch')
        self.assertEqual(self.client.get(reverse('branch-detail', args=[foreign_branch.pk])).status_code, 404)
