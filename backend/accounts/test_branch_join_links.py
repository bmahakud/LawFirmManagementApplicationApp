from datetime import timedelta
from unittest.mock import patch

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import CustomUser, FirmJoinLink, UserFirmRole
from firms.models import Firm, Branch


class BranchJoinLinkTests(APITestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Invitation Firm', firm_code='INVITE')
        self.branch = Branch.objects.create(firm=self.firm, branch_name='Puri', city='Puri', state='Odisha')
        self.owner = CustomUser.objects.create_user(username='owner', email='owner@example.test',
            phone_number='9000000000', user_type='super_admin', firm=self.firm)
        UserFirmRole.objects.get_or_create(user=self.owner, firm=self.firm, defaults={'user_type': 'super_admin'})

    def payload(self, identifier):
        return dict(email=f'member{identifier}@example.test', phone_number=f'9000000{identifier:03}',
                    first_name='New', last_name='Member', password='TestPassword123!')

    def create_link(self, role, branch=None):
        self.client.force_authenticate(self.owner)
        response = self.client.post(reverse('firmjoinlink-list'),
            dict(user_type=role, branch=str(branch.pk) if branch else None), format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.client.force_authenticate(None)
        return FirmJoinLink.objects.get(pk=response.data['id'])

    def test_each_team_role_joins_with_or_without_branch_and_can_login(self):
        for index, role in enumerate(['admin', 'advocate', 'paralegal']):
            for assigned, branch in enumerate([None, self.branch]):
                with self.subTest(role=role, branch=branch):
                    link = self.create_link(role, branch)
                    # Saved/stale tokens must not block a public invitation.
                    self.client.credentials(HTTP_AUTHORIZATION='Token expired-token')
                    details = self.client.get(reverse('firmjoinlink-details', args=[link.pk]))
                    self.assertEqual(details.status_code, 200, details.data)
                    self.assertEqual(details.data['branch_name'], branch.branch_name if branch else None)
                    data = self.payload(index * 2 + assigned + 1)
                    joined = self.client.post(reverse('firmjoinlink-join', args=[link.pk]), data, format='json')
                    self.assertEqual(joined.status_code, 201, joined.data)
                    user = CustomUser.objects.get(email=data['email'])
                    self.assertEqual(user.user_type, role)
                    self.assertEqual(user.firm, self.firm)
                    self.assertEqual(UserFirmRole.objects.get(user=user, firm=self.firm).branch, branch)
                    self.assertTrue(user.check_password(data['password']))
                    self.assertTrue(joined.data['token'])
                    link.refresh_from_db()
                    self.assertEqual(link.usage_count, 1)
                    self.client.credentials()
                    login = self.client.post(reverse('auth-login_username_password'),
                        {'username': data['email'], 'password': data['password']}, format='json')
                    self.assertEqual(login.status_code, 200, login.data)

    def test_other_firm_or_inactive_branch_is_rejected(self):
        other = Firm.objects.create(firm_name='Other Firm', firm_code='OTHER')
        foreign_branch = Branch.objects.create(firm=other, branch_name='Other')
        inactive_branch = Branch.objects.create(firm=self.firm, branch_name='Inactive', is_active=False)
        self.client.force_authenticate(self.owner)
        for branch in [foreign_branch, inactive_branch]:
            response = self.client.post(reverse('firmjoinlink-list'), {'user_type': 'admin', 'branch': str(branch.pk)})
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(FirmJoinLink.objects.count(), 0)

    def test_invalid_expired_used_and_inactive_branch_links_do_not_create_users(self):
        invalid_links = [
            FirmJoinLink.objects.create(firm=self.firm, user_type='admin', is_active=False),
            FirmJoinLink.objects.create(firm=self.firm, user_type='advocate', expires_at=timezone.now() - timedelta(days=1)),
            FirmJoinLink.objects.create(firm=self.firm, user_type='paralegal', max_uses=1, usage_count=1),
            FirmJoinLink.objects.create(firm=self.firm, user_type='admin', branch=self.branch),
        ]
        self.branch.is_active = False
        self.branch.save()
        for link in invalid_links:
            response = self.client.post(reverse('firmjoinlink-join', args=[link.pk]), self.payload(50), format='json')
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(CustomUser.objects.count(), 1)

    def test_duplicate_and_invalid_phone_are_validation_errors(self):
        link = self.create_link('admin')
        for updates in [{'email': self.owner.email}, {'phone_number': 'invalid'}]:
            response = self.client.post(reverse('firmjoinlink-join', args=[link.pk]),
                {**self.payload(50), **updates}, format='json')
            self.assertEqual(response.status_code, 400, response.data)
        link.refresh_from_db()
        self.assertEqual(link.usage_count, 0)
        self.assertEqual(CustomUser.objects.count(), 1)

    def test_direct_creation_without_branch_and_assignment_later_for_all_roles(self):
        self.client.force_authenticate(self.owner)
        for index, role in enumerate(['admin', 'advocate', 'paralegal']):
            data = {**self.payload(index + 10), 'user_type': role, 'branch_id': None}
            with patch('accounts.views.send_notification_email', return_value=True), patch('subscriptions.utils.can_add_user', return_value=(True, '', False)):
                created = self.client.post(reverse('user-add_user'), data, format='json')
            self.assertEqual(created.status_code, 201, created.data)
            user = CustomUser.objects.get(email=data['email'])
            membership = UserFirmRole.objects.get(user=user, firm=self.firm)
            self.assertIsNone(membership.branch)
            if role == 'admin':
                assigned = self.client.post(reverse('branch-assign-admin', args=[self.branch.pk]), {'admin_id': str(user.pk)})
                self.assertEqual(assigned.status_code, 200, assigned.data)
            updated = self.client.patch(reverse('user-detail', args=[user.pk]), {'branch': str(self.branch.pk)}, format='json')
            self.assertEqual(updated.status_code, 200, updated.data)
            membership.refresh_from_db()
            self.assertEqual(membership.branch, self.branch)
            cleared = self.client.patch(reverse('user-detail', args=[user.pk]), {'branch': None}, format='json')
            self.assertEqual(cleared.status_code, 200, cleared.data)
            membership.refresh_from_db()
            self.assertIsNone(membership.branch)
            user.refresh_from_db()
            self.assertEqual(user.username, data['email'])

    def test_branch_assignment_rejects_another_firm(self):
        link = self.create_link('advocate')
        joined = self.client.post(reverse('firmjoinlink-join', args=[link.pk]), self.payload(40), format='json')
        other = Firm.objects.create(firm_name='Other Firm', firm_code='OTHER')
        other_branch = Branch.objects.create(firm=other, branch_name='Other')
        self.client.force_authenticate(self.owner)
        updated = self.client.patch(reverse('user-detail', args=[joined.data['user']['id']]), {'branch': str(other_branch.pk)}, format='json')
        self.assertEqual(updated.status_code, 400, updated.data)
        self.assertIsNone(UserFirmRole.objects.get(user_id=joined.data['user']['id'], firm=self.firm).branch)

    def test_admin_cannot_generate_admin_or_owner_invitation(self):
        self.owner.user_type = 'admin'
        self.owner.save()
        self.client.force_authenticate(self.owner)
        for role in ['admin', 'super_admin', 'platform_owner']:
            response = self.client.post(reverse('firmjoinlink-list'), {'user_type': role})
            self.assertEqual(response.status_code, 403, response.data)

    def test_admin_and_advocate_links_inherit_their_branch_even_when_overridden(self):
        other_branch = Branch.objects.create(firm=self.firm, branch_name='Other Branch')
        for index, role in enumerate(['admin', 'advocate']):
            creator = CustomUser.objects.create_user(username=f'creator-{role}', email=f'{role}@example.test',
                user_type=role, firm=self.firm, phone_number=f'900000008{index}')
            UserFirmRole.objects.filter(user=creator, firm=self.firm).update(branch=self.branch)
            self.client.force_authenticate(creator)
            for requested_branch in [None, str(other_branch.pk)]:
                created = self.client.post(reverse('firmjoinlink-list'), {'user_type': 'client', 'branch': requested_branch}, format='json')
                self.assertEqual(created.status_code, 201, created.data)
                self.assertEqual(created.data['branch'], self.branch.pk)
                self.assertEqual(created.data['branch_name'], self.branch.branch_name)
                updated = self.client.patch(reverse('firmjoinlink-detail', args=[created.data['id']]), {'branch': str(other_branch.pk)}, format='json')
                self.assertEqual(updated.status_code, 200, updated.data)
                self.assertEqual(updated.data['branch'], self.branch.pk)
                self.client.force_authenticate(None)
                joined = self.client.post(reverse('firmjoinlink-join', args=[created.data['id']]), self.payload(70 + index * 2 + bool(requested_branch)), format='json')
                self.assertEqual(joined.status_code, 201, joined.data)
                self.assertEqual(UserFirmRole.objects.get(user_id=joined.data['user']['id'], firm=self.firm).branch, self.branch)
                self.client.force_authenticate(creator)

    def test_admin_and_advocate_without_branch_cannot_select_another_branch(self):
        for index, role in enumerate(['admin', 'advocate']):
            creator = CustomUser.objects.create_user(username=f'creator-{role}', user_type=role,
                firm=self.firm, phone_number=f'900000008{index}')
            self.client.force_authenticate(creator)
            response = self.client.post(reverse('firmjoinlink-list'), {'user_type': 'client', 'branch': str(self.branch.pk)}, format='json')
            self.assertEqual(response.status_code, 201, response.data)
            self.assertIsNone(response.data['branch'])

    def test_advocate_can_list_own_links_without_seeing_others(self):
        creator = CustomUser.objects.create_user(username='advocate', user_type='advocate', firm=self.firm, phone_number='9000000080')
        own = FirmJoinLink.objects.create(created_by=creator, firm=self.firm, user_type='client')
        other = FirmJoinLink.objects.create(created_by=self.owner, firm=self.firm, user_type='client')
        self.client.force_authenticate(creator)
        response = self.client.get(reverse('firmjoinlink-list'))
        self.assertEqual(response.status_code, 200)
        ids = [row['id'] for row in response.data['results']]
        self.assertIn(str(own.pk), ids)
        self.assertNotIn(str(other.pk), ids)
