from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate
from accounts.models import CustomUser, UserFirmRole
from firms.models import Firm, Branch
from cases.models import Case
from cases.access import visible_cases, editable_cases, case_access
from clients.models import Client, Lead
from clients.views import LeadViewSet


class LeadRoleTests(TestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Synthetic CRM firm', firm_code='CRM-TEST')
        self.other = Firm.objects.create(firm_name='Other synthetic firm', firm_code='OTHER-CRM')
        self.branch = Branch.objects.create(firm=self.firm, branch_name='Branch A')
        self.branch_b = Branch.objects.create(firm=self.firm, branch_name='Branch B')
        self.owner = self.person('owner', 'super_admin')
        self.admin = self.person('admin', 'admin', self.branch)
        self.adv = self.person('advocate', 'advocate', self.branch)
        self.adv_b = self.person('other-branch', 'advocate', self.branch_b)
        self.foreign = self.person('foreign', 'advocate', firm=self.other)
        self.record = Client.objects.create(firm=self.firm, first_name='Synthetic', last_name='Client', assigned_advocate=self.adv)

    def person(self, name, role, branch=None, firm=None):
        firm = firm or self.firm
        user = CustomUser.objects.create_user(username=name, email=name+'@example.invalid', phone_number='000'+str(CustomUser.objects.count()+1).zfill(7), user_type=role, firm=firm)
        UserFirmRole.objects.update_or_create(user=user, firm=firm, defaults={'user_type': role, 'branch': branch, 'is_active': True})
        return user

    def request(self, user, action, data=None, pk=None, method='post'):
        request = getattr(APIRequestFactory(), method)('/api/leads/', data or {}, format='json')
        force_authenticate(request, user)
        return LeadViewSet.as_view({method: action})(request, **({'pk': pk} if pk else {}))

    def new_lead(self, user, handler):
        return self.request(user, 'create', {'title': 'Synthetic lead', 'prospect_name': 'Test Prospect',
                                            'prospect_phone': '0000000000', 'assigned_advocate': str(handler.pk)})

    def test_assignment_exposes_cases_created_by_superadmin_and_admin(self):
        for creator in (self.owner, self.admin):
            case = Case.objects.create(firm=self.firm, client=self.record, created_by=creator,
                                       creator_role=creator.user_type, assigned_advocate=self.adv, case_type='Civil')
            self.assertTrue(visible_cases(self.adv).filter(pk=case.pk).exists())
            self.assertTrue(editable_cases(self.adv).filter(pk=case.pk).exists())
            self.assertEqual(case_access(self.adv, case), 'edit')
            self.assertEqual(case_access(creator, case), 'manage')
            self.assertFalse(visible_cases(self.adv_b).filter(pk=case.pk).exists())

    def test_assignment_does_not_cross_tenants_or_revoked_memberships(self):
        case = Case.objects.create(firm=self.other, client=self.record, assigned_advocate=self.adv, case_type='Civil')
        self.assertFalse(visible_cases(self.adv).filter(pk=case.pk).exists())
        case.firm = self.firm
        case.save()
        UserFirmRole.objects.filter(user=self.adv).update(is_active=False)
        self.assertFalse(visible_cases(self.adv).filter(pk=case.pk).exists())

    def test_role_scoped_options(self):
        for user, expected in ((self.owner, {self.owner.pk, self.adv.pk, self.adv_b.pk}),
                               (self.admin, {self.admin.pk, self.adv.pk}), (self.adv, {self.adv.pk})):
            response = self.request(user, 'assignment_options', method='get')
            self.assertEqual(response.status_code, 200)
            self.assertEqual({p['id'] for p in response.data['assignees']}, {str(pk) for pk in expected})

    def test_superadmin_can_assign_self_or_firm_advocate(self):
        for handler in (self.owner, self.adv, self.adv_b):
            response = self.new_lead(self.owner, handler)
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data['assigned_advocate'], handler.pk)

    def test_admin_can_assign_self_or_branch_advocate(self):
        for handler in (self.admin, self.adv):
            response = self.new_lead(self.admin, handler)
            self.assertEqual(response.status_code, 201, response.data)
        for handler in (self.adv_b, self.foreign, self.owner):
            self.assertEqual(self.new_lead(self.admin, handler).status_code, 403)

    def test_advocate_cannot_assign_another_advocate(self):
        self.assertEqual(self.new_lead(self.adv, self.adv_b).status_code, 403)
        self.assertEqual(self.new_lead(self.adv, self.adv).status_code, 201)

    def test_conversion_retains_handler_branch_and_case_access(self):
        response = self.new_lead(self.admin, self.adv)
        response = self.request(self.admin, 'convert', pk=response.data['id'])
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get(pk=response.data['case_id'])
        self.assertEqual(case.assigned_advocate, self.adv)
        self.assertEqual(case.branch, self.branch)
        self.assertTrue(visible_cases(self.adv).filter(pk=case.pk).exists())

    def test_admin_cannot_update_or_convert_other_branch_lead(self):
        lead = Lead.objects.create(firm=self.firm, assigned_advocate=self.adv_b, title='Other branch')
        self.assertEqual(self.request(self.admin, 'partial_update', {'title':'Denied'}, pk=lead.pk, method='patch').status_code, 404)
        self.assertEqual(self.request(self.admin, 'convert', pk=lead.pk).status_code, 404)

    def test_update_rejects_cross_branch_assignment_and_client(self):
        lead = Lead.objects.create(firm=self.firm, assigned_advocate=self.adv, client=self.record, title='Assigned')
        foreign_client = Client.objects.create(firm=self.other, first_name='Foreign', last_name='Client')
        for data in ({'assigned_advocate':str(self.adv_b.pk)}, {'client':str(foreign_client.pk)}):
            response = self.request(self.admin, 'partial_update', data, pk=lead.pk, method='patch')
            self.assertEqual(response.status_code, 403, response.data)
        lead.refresh_from_db()
        self.assertEqual(lead.assigned_advocate, self.adv)
        self.assertEqual(lead.client, self.record)

    def test_admin_client_options_are_scoped(self):
        Client.objects.create(firm=self.firm, first_name='Other', last_name='Branch', assigned_advocate=self.adv_b)
        response = self.request(self.admin, 'assignment_options', method='get')
        self.assertEqual([p['id'] for p in response.data['clients']], [str(self.record.pk)])

    def test_assigned_advocate_can_patch_case_but_cannot_delete_it(self):
        from cases.views import CaseViewSet
        case = Case.objects.create(firm=self.firm, client=self.record, created_by=self.owner,
                                   creator_role='super_admin', assigned_advocate=self.adv, case_type='Civil')
        request = APIRequestFactory().patch('/api/cases/cases/', {'description':'Updated by assigned advocate'}, format='json')
        force_authenticate(request, self.adv)
        response = CaseViewSet.as_view({'patch':'partial_update'})(request, pk=case.pk)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['access'], 'edit')
        case.refresh_from_db()
        self.assertEqual(case.description, 'Updated by assigned advocate')
        self.assertEqual(case.created_by, self.owner)
        request = APIRequestFactory().delete('/api/cases/cases/')
        force_authenticate(request, self.adv)
        response = CaseViewSet.as_view({'delete':'destroy'})(request, pk=case.pk)
        self.assertEqual(response.status_code, 403, response.data)
        self.assertTrue(Case.objects.filter(pk=case.pk).exists())

    def test_reassignment_removes_previous_advocate_edit_access(self):
        case = Case.objects.create(firm=self.firm, client=self.record, created_by=self.owner,
                                   creator_role='super_admin', assigned_advocate=self.adv, case_type='Civil')
        case.assigned_advocate = self.adv_b
        case.save()
        self.assertFalse(editable_cases(self.adv).filter(pk=case.pk).exists())
        self.assertIsNone(case_access(self.adv, case))
        self.assertEqual(case_access(self.adv_b, case), 'edit')
