from rest_framework import viewsets, status, permissions, serializers, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.authtoken.models import Token
from django.utils import timezone
from django.core.mail import send_mail
from django.conf import settings
import random
import string
from datetime import timedelta
import requests
from django.db.models import F, Q
from django.db import transaction
from django_filters.rest_framework import DjangoFilterBackend


from .models import CustomUser, LoginCredential, OTPVerification, UserInvitation, UserFirmRole, GlobalConfiguration, FirmJoinLink
from firms.models import Firm, Branch
from audit.models import AuditLog
from .serializers import (
    CustomUserSerializer, LoginCredentialSerializer,
    OTPVerificationSerializer, UserInvitationSerializer,
    UserRegistrationSerializer, UsernamePasswordLoginSerializer,
    PhoneOTPLoginSerializer, EmailOTPLoginSerializer,
    OTPVerifySerializer, SetPasswordSerializer, ChangePasswordSerializer,
    ForgotPasswordLookupSerializer, ForgotPasswordRequestOTPSerializer,
    ForgotPasswordVerifyOTPSerializer, ForgotPasswordResetSerializer,
    UserFirmRoleSerializer, GlobalConfigurationSerializer,
    FirmJoinLinkSerializer, PublicJoinSerializer
)


def generate_otp():
    """Generate 6-digit OTP"""
    return ''.join(random.choices(string.digits, k=6))


def send_otp_sms(phone_number, otp_code):
    """Send OTP via MSG91"""
    if getattr(settings, 'OTP_TEST_MODE', False):
        print(f"OTP_TEST_MODE: Skip sending SMS to {phone_number}. OTP is {otp_code}")
        return True

    url = "https://control.msg91.com/api/v5/otp"
    
    # Clean phone number for MSG91 (expects digits only, including country code)
    mobile = phone_number.replace('+', '').replace(' ', '').replace('-', '')
    if len(mobile) == 10:
        mobile = f"91{mobile}" # Default to India if only 10 digits
        
    payload = {
        "template_id": settings.MSG91_TEMPLATE_ID,
        "mobile": mobile,
        "authkey": settings.MSG91_AUTHKEY,
        "otp": otp_code,
        "otp_length": len(otp_code)
    }
    
    headers = {
        "Content-Type": "application/json"
    }

    try:
        response = requests.post(url, json=payload, headers=headers)
        res_data = response.json()
        if res_data.get('type') == 'success':
            return True
        print(f"MSG91 Error for {mobile}: {res_data.get('message')}")
        return False
    except Exception as e:
        print(f"Failed to send MSG91 SMS to {mobile}: {str(e)}")
        return False


def send_notification_email(email, subject, message):
    """Send generic notification email with error handling"""
    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [email],
            fail_silently=False,
        )
        return True
    except Exception as e:
        print(f"Failed to send email to {email}: {str(e)}")
        return False


def send_otp_email(email, otp_code):
    """Send OTP via Email"""
    subject = 'Your OTP for AntLegal Management System'
    message = f'Your OTP is: {otp_code}\n\nThis OTP is valid for 10 minutes.'
    return send_notification_email(email, subject, message)


def log_audit(user, action, description='', ip_address=None, user_agent=None):
    """Create audit log entry"""
    AuditLog.objects.create(
        user=user,
        action=action,
        description=description,
        ip_address=ip_address,
        user_agent=user_agent or ''
    )


class CustomUserViewSet(viewsets.ModelViewSet):
    queryset = CustomUser.objects.all()
    serializer_class = CustomUserSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter, DjangoFilterBackend]
    search_fields = ['username', 'email', 'first_name', 'last_name', 'phone_number']
    filterset_fields = ['is_active', 'firm']
    ordering_fields = ['created_at', 'id']
    
    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_name='lookup')
    def lookup(self, request):
        """Lookup an existing user by email or phone number (for auto-filling) - Platform Owner only"""
        # Strictly enforce tenant isolation: only Platform Owner can perform cross-firm lookups
        if request.user.user_type != 'platform_owner':
            return Response({'found': False})

        email = request.query_params.get('email')
        phone = request.query_params.get('phone')
        
        if not email and not phone:
            return Response({'error': 'Email or phone is required'}, status=400)
            
        filters = Q()
        if email:
            filters |= Q(email=email) | Q(username=email)
        if phone:
            filters |= Q(phone_number=phone)
            
        user = CustomUser.objects.filter(filters).first()
        
        if user:
            return Response({
                'found': True,
                'id': str(user.id),
                'first_name': user.first_name,
                'last_name': user.last_name,
                'user_type': user.user_type,
                'email': user.email,
                'phone_number': user.phone_number
            })
            
        return Response({'found': False})
    
    def get_queryset(self):
        user = self.request.user
        role = self.request.query_params.get('user_type')
        queryset = CustomUser.objects.select_related('firm').prefetch_related('firm_memberships__firm', 'firm_memberships__branch')
        associated_firm = self.request.query_params.get('associated_firm') if self.action == 'list' else None
        if associated_firm is not None and user.user_type != 'platform_owner':
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('Only Platform Owners can list users by associated firm.')
        if user.user_type == 'platform_owner':
            if associated_firm is not None:
                firm_id = serializers.UUIDField().run_validation(associated_firm)
                memberships = UserFirmRole.objects.filter(firm_id=firm_id)
                active_memberships = memberships.filter(is_active=True)
                legacy = Q(firm_id=firm_id) & ~Q(pk__in=memberships.values('user_id'))
                if role:
                    active_memberships = active_memberships.filter(user_type=role)
                    legacy &= Q(user_type=role)
                return queryset.filter(Q(pk__in=active_memberships.values('user_id')) | legacy)
            return queryset.filter(user_type=role) if role else queryset
        elif user.user_type in ['super_admin', 'admin']:
            if not user.firm_id:
                return queryset.none()
            if self.kwargs.get('pk') == str(user.pk):
                return queryset.filter(pk=user.pk)
            memberships = UserFirmRole.objects.filter(firm_id=user.firm_id, is_active=True)
            legacy = Q(firm_id=user.firm_id) & ~Q(pk__in=UserFirmRole.objects.filter(firm_id=user.firm_id).values('user_id'))
            if role:
                memberships = memberships.filter(user_type=role)
                legacy &= Q(user_type=role)
            branch = self.request.query_params.get('branch')
            if user.user_type == 'admin':
                own_membership = UserFirmRole.objects.filter(user=user, firm_id=user.firm_id, is_active=True).first()
                if not own_membership or not own_membership.branch_id:
                    return queryset.none()
                memberships = memberships.filter(branch_id=own_membership.branch_id)
                legacy = Q(pk__in=[])
            if branch == 'unassigned':
                memberships = memberships.filter(branch__isnull=True)
            elif branch:
                branch_id = serializers.UUIDField().run_validation(branch)
                memberships = memberships.filter(branch_id=branch_id)
                legacy = Q(pk__in=[])
            return queryset.filter(Q(pk__in=memberships.values('user_id')) | legacy).distinct()
        elif user.user_type in ['advocate', 'paralegal']:
            queryset = queryset.filter(
                Q(firm=user.firm) | Q(firm_memberships__firm=user.firm)
            ).distinct()
            return queryset.filter(user_type=role) if role else queryset
        return queryset.filter(id=user.id)

    def perform_create(self, serializer):
        user = self.request.user
        email = self.request.data.get('email')
        user_type = self.request.data.get('user_type', 'client')
        
        # Check if user already exists
        existing_user = CustomUser.objects.filter(email=email).first()
        
        if existing_user and user_type == 'client':
            # Link existing client to this firm
            instance = existing_user
            if user.firm:
                from .models import UserFirmRole
                UserFirmRole.objects.get_or_create(
                    user=instance,
                    firm=user.firm,
                    defaults={'user_type': 'client', 'is_last_active': True}
                )
        else:
            # Create new user
            instance = serializer.save(user_type=user_type, firm=user.firm if user.firm else None)

        # Auto-create Client record when a client user is created/linked
        if user_type == 'client':
            from clients.models import Client as ClientRecord
            advocate = user if user.user_type == 'advocate' else None
            ClientRecord.objects.get_or_create(
                user_account=instance,
                firm=user.firm,
                defaults={
                    'first_name': instance.first_name,
                    'last_name': instance.last_name,
                    'email': instance.email,
                    'phone_number': instance.phone_number or '',
                    'assigned_advocate': advocate,
                }
            )
    
    def get_object(self):
        """Return 403 instead of 404 when object exists but user lacks permission"""
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied
        from django.core.exceptions import ValidationError as DjangoValidationError
        pk = self.kwargs.get('pk')
        try:
            obj = CustomUser.objects.get(pk=pk)
        except (CustomUser.DoesNotExist, DjangoValidationError, ValueError, TypeError):
            from django.http import Http404
            raise Http404
        if not self.get_queryset().filter(pk=pk).exists():
            raise DRFPermDenied("You do not have permission to access this resource.")
        return obj

    @action(detail=False, methods=['get', 'patch'], permission_classes=[permissions.IsAuthenticated], url_path='me', url_name='me')
    def me(self, request):
        """
        GET  /api/users/me/  - Return currently authenticated user's profile
        PATCH /api/users/me/  - Partially update currently authenticated user's profile
        """
        user = request.user
        if request.method == 'GET':
            serializer = CustomUserSerializer(user, context={'request': request})
            return Response(serializer.data)
        elif request.method == 'PATCH':
            # Restrict which fields are patchable via this endpoint
            allowed_fields = {
                'first_name', 'last_name', 'date_of_birth', 'gender',
                'address_line_1', 'address_line_2', 'city', 'state',
                'country', 'postal_code', 'profile_image',
                'hourly_rate', 'consultation_fee', 'case_fee', 'fee_currency',
            }
            data = {k: v for k, v in request.data.items() if k in allowed_fields}
            serializer = CustomUserSerializer(user, data=data, partial=True, context={'request': request})
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data)

    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='register')
    def register(self, request):
        """Client, Advocate, and Super Admin self-registration"""
        serializer = UserRegistrationSerializer(data=request.data)
        if serializer.is_valid():
            password = request.data.get('password')
            user = serializer.save()
            token, _ = Token.objects.get_or_create(user=user)
            
            if user.user_type == 'super_admin':
                reg_type = "Super Admin (Firm Owner)"
            elif user.user_type == 'advocate':
                reg_type = "Advocate"
            else:
                reg_type = "Client"
            
            # Send Welcome Email
            subject = f"Welcome to AntLegal - Account Created"
            message = (
                f"Hello {user.first_name or user.username},\n\n"
                f"Your account has been successfully created as {reg_type}.\n\n"
                f"Your login details:\n"
                f"Username: {user.email}\n"
                f"Password: {password}\n\n"
                f"You can now login at our portal and start using the system.\n\n"
                f"Regards,\nAntLegal Team"
            )
            send_notification_email(user.email, subject, message)
            
            log_audit(user, 'create_user', f'{reg_type} self-registered')
            return Response({
                'user': CustomUserSerializer(user).data,
                'token': token.key
            }, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='send_phone_otp')
    def send_phone_otp(self, request):
        """
        Send OTP to phone number for verification
        POST /api/accounts/users/send_phone_otp/
        Body: { "phone_number": "+919876543210", "purpose": "registration" or "update" }
        """
        phone_number = request.data.get('phone_number')
        purpose = request.data.get('purpose', 'registration')
        
        if not phone_number:
            return Response({'error': 'Phone number is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Check if phone already exists (for registration)
        if purpose == 'registration':
            if CustomUser.objects.filter(phone_number=phone_number).exists():
                return Response(
                    {'error': 'This phone number is already registered'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        # Generate and send OTP
        from django.conf import settings
        
        # TEST MODE: Use 999999 as OTP
        if getattr(settings, 'OTP_TEST_MODE', False):
            otp_code = '999999'
        else:
            otp_code = generate_otp()
        
        expires_at = timezone.now() + timedelta(minutes=10)
        
        # Store OTP in cache for registration, or in DB for profile update
        if purpose == 'registration':
            from django.core.cache import cache
            cache_key = f'phone_otp_{phone_number}'
            cache.set(cache_key, {
                'otp': otp_code,
                'expires_at': expires_at.isoformat(),
                'attempts': 0,
                'verified': False
            }, timeout=600)  # 10 minutes
        else:
            # For profile update, user must be authenticated
            if not request.user.is_authenticated:
                return Response({'error': 'Authentication required'}, status=status.HTTP_401_UNAUTHORIZED)
            
            OTPVerification.objects.create(
                user=request.user,
                otp_type='phone',
                otp_code=otp_code,
                expires_at=expires_at
            )
        
        # Send SMS
        send_otp_sms(phone_number, otp_code)
        
        from django.conf import settings
        message = f'OTP sent to {phone_number}'
        if getattr(settings, 'OTP_TEST_MODE', False):
            message += ' (TEST MODE: Use 999999)'
        
        return Response({
            'message': message,
            'expires_in_minutes': 10
        }, status=status.HTTP_200_OK)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='verify_phone_otp')
    def verify_phone_otp(self, request):
        """
        Verify OTP for phone number
        POST /api/accounts/users/verify_phone_otp/
        Body: { "phone_number": "+919876543210", "otp": "123456", "purpose": "registration" or "update" }
        """
        import re
        from django.conf import settings
        from django.core.cache import cache

        phone_number = request.data.get('phone_number')
        otp = request.data.get('otp')
        purpose = request.data.get('purpose', 'registration')
        
        if not phone_number or not otp:
            return Response(
                {'error': 'Phone number and OTP are required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        if purpose == 'registration':
            
            # TEST MODE: Accept 999999 as valid OTP in development
            if getattr(settings, 'OTP_TEST_MODE', False) and otp == '999999':
                cache_key = f'phone_otp_{phone_number}'
                cache.set(cache_key, {
                    'otp': '999999',
                    'expires_at': (timezone.now() + timedelta(hours=1)).isoformat(),
                    'attempts': 0,
                    'verified': True
                }, timeout=3600)
                return Response({
                    'message': 'Phone number verified successfully (TEST MODE)',
                    'verified': True
                }, status=status.HTTP_200_OK)
            
            cache_key = f'phone_otp_{phone_number}'
            otp_data = cache.get(cache_key)
            
            if not otp_data:
                return Response(
                    {'error': 'OTP expired or not found. Please request a new one.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Check expiry
            expires_at = timezone.datetime.fromisoformat(otp_data['expires_at'])
            if timezone.now() > expires_at:
                cache.delete(cache_key)
                return Response(
                    {'error': 'OTP has expired. Please request a new one.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Check attempts
            if otp_data['attempts'] >= 5:
                cache.delete(cache_key)
                return Response(
                    {'error': 'Maximum verification attempts exceeded. Please request a new OTP.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Verify OTP
            if otp_data['otp'] == otp:
                otp_data['verified'] = True
                cache.set(cache_key, otp_data, timeout=3600)  # Keep verified status for 1 hour
                return Response({
                    'message': 'Phone number verified successfully',
                    'verified': True
                }, status=status.HTTP_200_OK)
            else:
                otp_data['attempts'] += 1
                cache.set(cache_key, otp_data, timeout=600)
                remaining = 5 - otp_data['attempts']
                return Response(
                    {'error': f'Invalid OTP. {remaining} attempts remaining.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        else:
            # For profile update
            if not request.user.is_authenticated:
                return Response({'error': 'Authentication required'}, status=status.HTTP_401_UNAUTHORIZED)
            
            try:
                otp_record = OTPVerification.objects.filter(
                    user=request.user,
                    otp_type='phone',
                    is_verified=False
                ).latest('created_at')
                
                if otp_record.is_expired():
                    return Response(
                        {'error': 'OTP has expired. Please request a new one.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                if otp_record.attempts >= 5:
                    return Response(
                        {'error': 'Maximum verification attempts exceeded. Please request a new OTP.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                otp_record.attempts += 1
                otp_record.save()
                
                is_test_otp = getattr(settings, 'OTP_TEST_MODE', False) and (otp == getattr(settings, 'OTP_TEST_CODE', '999999') or otp == '999999')
                if is_test_otp or otp_record.otp_code == otp:
                    otp_record.is_verified = True
                    otp_record.save()
                    
                    if request.user and request.user.is_authenticated:
                        request.user.is_phone_verified = True
                        target_phone = request.data.get('phone_number') or request.data.get('new_phone_number')
                        if target_phone:
                            clean_target = re.sub(r'\D', '', str(target_phone))
                            existing_owner = CustomUser.objects.filter(phone_number=clean_target).exclude(id=request.user.id).first()
                            if existing_owner:
                                return Response({
                                    'error': 'This phone number is already registered to another account.'
                                }, status=status.HTTP_400_BAD_REQUEST)
                            request.user.phone_number = clean_target
                        request.user.save()
                    
                    return Response({
                        'message': 'Phone number verified successfully',
                        'verified': True
                    }, status=status.HTTP_200_OK)
                else:
                    remaining = 5 - otp_record.attempts
                    return Response(
                        {'error': f'Invalid OTP. {remaining} attempts remaining.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                    
            except OTPVerification.DoesNotExist:
                return Response(
                    {'error': 'No OTP found. Please request a new one.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='add_user')
    def add_user(self, request):
        if request.user.user_type != 'platform_owner' or request.data.get('user_type') != 'super_admin':
            return self._add_user(request, request.data)

        from django.db import transaction
        from django.core.exceptions import ValidationError as DjangoValidationError
        from firms.serializers import FirmSerializer
        data = request.data.copy()
        with transaction.atomic():
            new_firm = data.pop('new_firm', None)
            if new_firm is not None:
                if data.get('firm'):
                    return Response({'error': 'Select an existing firm or create a new firm, not both.'}, status=400)
                if not isinstance(new_firm, dict):
                    return Response({'error': 'New firm details must be an object.'}, status=400)
                serializer = FirmSerializer(data=new_firm)
                serializer.is_valid(raise_exception=True)
                firm = serializer.save()
                data['firm'] = str(firm.pk)
            else:
                try:
                    firm = Firm.objects.select_for_update().get(pk=data.get('firm'))
                except (Firm.DoesNotExist, ValueError, TypeError, DjangoValidationError):
                    return Response({'error': 'Select a valid law firm without a Firm Owner.'}, status=400)

            has_owner = CustomUser.objects.filter(firm=firm, user_type='super_admin').exists() or UserFirmRole.objects.filter(
                firm=firm, user_type='super_admin', is_active=True).exists()
            if has_owner:
                return Response({'error': 'This law firm already has a Firm Owner. Select another firm.'}, status=400)
            response = self._add_user(request, data)
            if response.status_code >= 400:
                # Do not leave an orphan firm or partly created owner after a failed submission.
                transaction.set_rollback(True)
            return response

    def _add_user(self, request, data):
        """Add user with role-based hierarchy"""
        user = request.user
        user_type_to_add = data.get('user_type')
        existing_user_id = data.get('existing_user_id')  # For linking existing advocates
        if user.user_type == 'admin':
            data = data.copy()
            membership = UserFirmRole.objects.filter(user=user, firm=user.firm, is_active=True).first()
            data['branch_id'] = str(membership.branch_id) if membership and membership.branch_id else None
        if data.get('branch_id'):
            target_firm = data.get('firm') if user.user_type == 'platform_owner' else user.firm_id
            branch_field = serializers.PrimaryKeyRelatedField(queryset=Branch.objects.filter(firm_id=target_firm, is_active=True))
            try:
                branch_field.run_validation(data['branch_id'])
            except serializers.ValidationError:
                return Response({'error': 'Select an active branch belonging to this firm.'}, status=400)
        
        # ============================================================================
        # LINK EXISTING ADVOCATE TO FIRM
        # ============================================================================
        if existing_user_id and user_type_to_add == 'advocate':
            if user.user_type not in ['super_admin', 'admin']:
                return Response(
                    {'error': 'Only Super Admin or Admin can add advocates to firm'},
                    status=status.HTTP_403_FORBIDDEN
                )
            
            try:
                existing_advocate = CustomUser.objects.get(id=existing_user_id, user_type='advocate')
            except CustomUser.DoesNotExist:
                return Response(
                    {'error': 'Advocate not found'},
                    status=status.HTTP_404_NOT_FOUND
                )
            
            if user.user_type in ['super_admin', 'admin']:
                firm = user.firm
            else:
                firm_id = data.get('firm')
                firm = Firm.objects.filter(id=firm_id).first() if firm_id else user.firm

            if not firm:
                return Response(
                    {'error': 'A firm must be selected or associated with your account.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Check if advocate is already in this firm
            if UserFirmRole.objects.filter(user=existing_advocate, firm=firm).exists():
                return Response(
                    {'error': 'This advocate is already part of your firm'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Create UserFirmRole mapping
            branch_id = data.get('branch_id')
            branch = None
            if branch_id:
                branch = Branch.objects.filter(id=branch_id, firm=firm).first()
            
            membership = UserFirmRole.objects.create(
                user=existing_advocate,
                firm=firm,
                user_type='advocate',
                branch=branch
            )
            
            # If this is their first firm, set it as active
            if existing_advocate.firm_memberships.count() == 1:
                membership.is_last_active = True
                membership.save()
                existing_advocate.firm = firm
                existing_advocate.save()
            
            log_audit(
                user, 
                'add_advocate', 
                f"Added existing advocate {existing_advocate.get_full_name()} to {firm.firm_name}"
            )
            
            return Response({
                'user': CustomUserSerializer(existing_advocate).data,
                'membership': UserFirmRoleSerializer(membership).data,
                'message': f'Advocate added to {firm.firm_name} successfully.'
            }, status=status.HTTP_200_OK)
        
        # ============================================================================
        # ROLE-BASED USER CREATION HIERARCHY
        # ============================================================================
        
        # PLATFORM OWNER can add PARTNER_MANAGER or SUPER_ADMIN
        if user.user_type == 'platform_owner':
            allowed_types = ['partner_manager', 'super_admin']
            if user_type_to_add not in allowed_types:
                return Response(
                    {'error': f'Platform Owner can only add: {", ".join(allowed_types)}'},
                    status=status.HTTP_403_FORBIDDEN
                )
            firm = data.get('firm')
            if user_type_to_add == 'super_admin' and not firm:
                return Response(
                    {'error': 'Firm is required for Super Admin'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            # If partner_manager, firm can be optional or handled if firm creation happened
            if user_type_to_add == 'partner_manager' and not firm:
                # Assuming firm is linked to partner manager in some cases
                pass
        
        # PARTNER_MANAGER can add SUPER_ADMIN (within their firm) and create firms
        elif user.user_type == 'partner_manager':
            if user_type_to_add != 'super_admin':
                return Response(
                    {'error': 'Partner Manager can only add Super Admin users'},
                    status=status.HTTP_403_FORBIDDEN
                )
            firm = data.get('firm')
            if not firm:
                # Check if firm_name is provided to create on the fly
                firm_name = data.get('firm_name')
                if firm_name:
                    firm_code = ''.join(random.choices(string.ascii_uppercase + string.digits, k=8))
                    firm = Firm.objects.create(
                        firm_name=firm_name,
                        firm_code=firm_code,
                        # other fields...
                        city=data.get('city', ''),
                        state=data.get('state', ''),
                        country=data.get('country', 'India'),
                        phone_number=data.get('phone_number', ''),
                        email=data.get('email', '')
                    )
                else:
                    return Response(
                        {'error': 'Firm or firm_name is required for Super Admin'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
        
        # SUPER_ADMIN can add: ADMIN, ADVOCATE, PARALEGAL, CLIENT, SUPER_ADMIN (within their firm)
        elif user.user_type == 'super_admin':
            allowed_types = ['admin', 'advocate', 'paralegal', 'client', 'super_admin']
            if user_type_to_add not in allowed_types:
                return Response(
                    {'error': f'Super Admin can only add: {", ".join(allowed_types)}'},
                    status=status.HTTP_403_FORBIDDEN
                )
            firm = user.firm
            if not firm:
                return Response(
                    {'error': 'Super Admin must be associated with a firm'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        # ADMIN can add: ADVOCATE, PARALEGAL, CLIENT (within their firm)
        elif user.user_type == 'admin':
            allowed_types = ['advocate', 'paralegal', 'client']
            if user_type_to_add not in allowed_types:
                return Response(
                    {'error': f'Admin can only add: {", ".join(allowed_types)}'},
                    status=status.HTTP_403_FORBIDDEN
                )
            firm = user.firm
            if not firm:
                return Response(
                    {'error': 'Admin must be associated with a firm'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        # ADVOCATE can add: PARALEGAL (solo or within their firm)
        elif user.user_type == 'advocate':
            if user_type_to_add != 'paralegal':
                return Response(
                    {'error': 'Advocate can only add Paralegal users'},
                    status=status.HTTP_403_FORBIDDEN
                )
            firm = user.firm  # May be None for solo advocates — that's fine
        
        # PARALEGAL, CLIENT cannot add users
        else:
            return Response(
                {'error': f'{user.get_user_type_display()} cannot add users'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        # ============================================================================
        # CHECK SUBSCRIPTION LIMITS (ONLY for firm users, NOT for solo advocates)
        # ============================================================================
        if firm and user.user_type in ['super_admin', 'admin']:
            # Only check limits for firm-based super_admin and admin
            # Solo advocates are exempt from subscription limits
            from subscriptions.utils import can_add_user
            
            can_add, message, upgrade_required = can_add_user(firm, user_type_to_add)
            if not can_add:
                return Response(
                    {
                        'error': message,
                        'upgrade_required': upgrade_required
                    },
                    status=status.HTTP_403_FORBIDDEN
                )
        
        # ============================================================================
        # NEW RESTRICTIONS (Super Admin & Branch Admin)
        # ============================================================================
        email = data.get('email')
        existing_user = CustomUser.objects.filter(Q(email=email) | Q(username=email)).first()
        
        # 1. Super Admin Restriction: Can't be part of multiple firms
        if user_type_to_add == 'super_admin':
            if existing_user and existing_user.firm_memberships.exists():
                return Response(
                    {'error': 'A Super Admin (Firm Owner) cannot be added to another firm.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        # 2. Prevent adding an existing Super Admin to any other firm
        if existing_user and existing_user.user_type == 'super_admin' and existing_user.firm != firm:
            if user.user_type != 'platform_owner':
                return Response(
                    {'error': 'A user with this email address is already registered in the system.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            return Response(
                {'error': 'This user is a Super Admin of another firm and cannot join a different firm.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 3. Branch Admin Restriction: Can't be in different branches
        if user_type_to_add == 'admin' and data.get('branch_id'):
            if existing_user:
                # Check if already assigned to any branch
                already_in_branch = UserFirmRole.objects.filter(
                    user=existing_user, 
                    branch__isnull=False
                ).exists()
                if already_in_branch:
                    return Response(
                        {'error': 'An Admin cannot be assigned to more than one branch.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
        
        # ============================================================================
        # CREATE OR LINK USER
        # ============================================================================
        
        # Resolve firm to Firm object if it's a string/UUID
        if firm and not isinstance(firm, Firm):
            try:
                firm = Firm.objects.get(pk=firm)
            except Firm.DoesNotExist:
                return Response(
                    {'error': 'Invalid firm ID'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        email = data.get('email')
        phone_number = data.get('phone_number')
        
        # Check if user already exists
        existing_user = CustomUser.objects.filter(Q(email=email) | Q(username=email)).first()
        
        if existing_user:
            # If we are adding a client, allow linking them to this firm even if they exist elsewhere
            if user_type_to_add == 'client':
                new_user = existing_user
                membership, created = UserFirmRole.objects.get_or_create(
                    user=new_user,
                    firm=firm,
                    defaults={'user_type': 'client'}
                )
                # Success, continue to client record creation
            else:
                return Response(
                    {'error': 'A user with this email already exists'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        else:
            raw_gender = data.get('gender')
            gender = '' if raw_gender is None else raw_gender
            if isinstance(gender, str):
                gender = gender.strip().upper()
                # Older onboarding forms submit the full choice label.
                labels = {label.upper(): code for code, label in CustomUser.GENDER_CHOICES}
                gender = labels.get(gender, gender)
            if gender not in ('', *(code for code, _ in CustomUser.GENDER_CHOICES)):
                return Response({'error': 'Select a valid gender or leave it blank.'}, status=status.HTTP_400_BAD_REQUEST)

            # Generate a temporary password if not provided
            temp_password = data.get('password') or ''.join(random.choices(string.ascii_letters + string.digits, k=12))
            
            try:
                new_user = CustomUser.objects.create_user(
                    username=email,
                    email=email,
                    phone_number=phone_number,
                    first_name=data.get('first_name', ''),
                    last_name=data.get('last_name', ''),
                    user_type=user_type_to_add,
                    firm=firm,
                    password=temp_password,
                    password_set=True if data.get('password') else False,
                    date_of_birth=data.get('date_of_birth') or None,
                    gender=gender,
                    aadhar_number=data.get('aadhar_number') or None,
                    pan_number=data.get('pan_number') or None,
                    address_line_1=data.get('address_line_1', ''),
                    address_line_2=data.get('address_line_2', ''),
                    city=data.get('city', ''),
                    state=data.get('state', ''),
                    country=data.get('country', 'India'),
                    postal_code=data.get('postal_code', ''),
                    bar_council_registration=data.get('bar_council_registration', ''),
                    bar_council_state=data.get('bar_council_state', ''),
                )
                
                # Create login credential
                LoginCredential.objects.create(
                    user=new_user,
                    username=email
                )
            except Exception as e:
                return Response(
                    {'error': f'Error creating user: {str(e)}'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        # Create UserFirmRole mapping (or update if exists) — skip for solo advocates
        branch_id = data.get('branch_id')
        branch = None
        if firm:
            if branch_id:
                branch = Branch.objects.filter(id=branch_id, firm=firm).first()

            membership, created = UserFirmRole.objects.get_or_create(
                user=new_user,
                firm=firm,
                defaults={'user_type': user_type_to_add, 'branch': branch}
            )
            
            if not created:
                if membership.user_type != user_type_to_add or membership.branch != branch:
                    membership.user_type = user_type_to_add
                    membership.branch = branch
                    membership.save()
            
            # Set as active if it's their only firm or first one added
            if new_user.firm_memberships.count() == 1:
                membership.is_last_active = True
                membership.save()
                new_user.firm = firm
                new_user.user_type = user_type_to_add
                new_user.save()

        # ============================================================================
        # AUTO-CREATE CLIENT RECORD (when admin adds a client)
        # ============================================================================
        if user_type_to_add == 'client':
            from clients.models import Client as ClientRecord
            assigned_advocate_id = data.get('assigned_advocate_id')
            advocate_obj = None
            if assigned_advocate_id:
                advocate_obj = CustomUser.objects.filter(id=assigned_advocate_id, user_type='advocate').first()
            
            # Use get_or_create so re-adding an existing client to a new firm
            # doesn't raise an IntegrityError on the user_account unique constraint.
            client_record, _ = ClientRecord.objects.get_or_create(
                user_account=new_user,
                firm=firm,
                defaults={
                    'first_name': new_user.first_name,
                    'last_name': new_user.last_name,
                    'email': new_user.email,
                    'phone_number': new_user.phone_number or '',
                    'brief_summary': data.get('brief_summary', ''),
                    'assigned_advocate': advocate_obj,
                }
            )
            # Update advocate assignment if provided and the record already existed
            if advocate_obj and client_record.assigned_advocate != advocate_obj:
                client_record.assigned_advocate = advocate_obj
                client_record.save()
        
        # ============================================================================
        # AUTO-ASSIGN PARALEGAL TO ADVOCATE (when advocate adds a paralegal)
        # ============================================================================
        if user_type_to_add == 'paralegal' and user.user_type == 'advocate':
            from .models import AdvocateParalegalAssignment
            AdvocateParalegalAssignment.objects.create(
                advocate=user,
                paralegal=new_user,
                firm=firm,
                assigned_by=user,
                is_active=True
            )

        # Create invitation (only if new or new to this firm)
        invitation = UserInvitation.objects.create(
            invited_by=user,
            invited_user=new_user,
            email=new_user.email,
            phone_number=new_user.phone_number,
            user_type=user_type_to_add,
            firm=firm,
            expires_at=timezone.now() + timedelta(days=7)
        )
        
        # Send notification
        join_link = f"https://antlegal.anthemgt.com/join?token={invitation.id}"
        firm_name = firm.firm_name if firm else "AntLegal Platform"
        role_display = user_type_to_add.replace('_', ' ').title()
        subject = f"Invite to join {firm_name} - AntLegal"
        message = (
            f"Hello {new_user.first_name or new_user.username},\n\n"
            f"You have been invited to join {firm_name} as a {role_display} on AntLegal.\n\n"
            f"Please click the link below to set up your account and get started:\n"
            f"{join_link}\n\n"
            f"This link will expire in 7 days.\n\n"
            f"Regards,\nAntLegal Team"
        )
        send_notification_email(new_user.email, subject, message)
        
        # Log audit
        log_audit(
            user, 
            'create_user', 
            f"Added {role_display}: {new_user.get_full_name()} to {firm_name}"
        )
        
        response_data = {
            'user': CustomUserSerializer(new_user).data,
            'invitation': UserInvitationSerializer(invitation).data,
            'message': f'User added successfully.'
        }
        if firm:
            response_data['membership'] = UserFirmRoleSerializer(membership).data
            response_data['message'] = f'User added to {firm.firm_name} successfully.'
        
        return Response(response_data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='switch_firm')
    def switch_firm(self, request):
        """
        Switch the authenticated user's active firm context.
        
        POST /api/users/switch_firm/
        Body: { "firm_id": "<uuid>" or null or "solo", "branch_id": "<uuid>" (optional) }
        
        - Supports switching to a formal law firm or to "Independent Practice" (Solo).
        - Updates the 'last active' pointer and syncs CustomUser.firm.
        """
        firm_id = request.data.get('firm_id')
        branch_id = request.data.get('branch_id')
        
        # Handle "solo" or null firm_id
        is_switching_to_solo = (firm_id is None or firm_id == 'solo' or firm_id == '')
        
        if is_switching_to_solo:
            # Check if user is allowed to have a solo context
            # We check all memberships to see if they have EVER been an advocate or client,
            # or if they are currently one.
            allowed_types = ['advocate', 'client']
            is_eligible = UserFirmRole.objects.filter(
                user=request.user, 
                user_type__in=allowed_types
            ).exists()
            
            if not is_eligible and request.user.user_type not in allowed_types:
                return Response(
                    {'error': 'Only individual advocates and clients can have an independent work environment.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            
            # Check if solo role already exists
            # We try to find the existing solo role to determine the correct user_type for the solo context
            membership = UserFirmRole.objects.filter(user=request.user, firm=None).first()
            
            if not membership:
                # Determine user_type for new solo role. 
                # If they are an advocate in ANY firm, they are a solo advocate.
                # Else they are a client.
                has_advocate_role = UserFirmRole.objects.filter(user=request.user, user_type='advocate').exists()
                solo_type = 'advocate' if has_advocate_role else 'client'
                
                membership = UserFirmRole.objects.create(
                    user=request.user,
                    firm=None,
                    user_type=solo_type,
                    is_last_active=True
                )
            
            firm_name_display = "Independent Practice (Solo)"
        else:
            try:
                # Fetch membership for the specific firm
                membership = UserFirmRole.objects.get(user=request.user, firm_id=firm_id)
                firm_name_display = membership.firm.firm_name
            except UserFirmRole.DoesNotExist:
                return Response(
                    {'error': 'You are not a member of this firm. Ask the firm admin to add you first.'},
                    status=status.HTTP_403_FORBIDDEN
                )
        
        if not is_switching_to_solo and membership.user_type == 'admin' and branch_id and str(membership.branch_id) != str(branch_id):
            return Response({'error': 'Only a Firm Owner can change your branch assignment.'}, status=403)

        # Re-activate the membership if it was deactivated
        if not membership.is_active:
            membership.is_active = True
        
        # Deactivate all other last_active flags
        request.user.firm_memberships.update(is_last_active=False)
        
        # Mark this one as last active
        membership.is_last_active = True
        
        # Update branch if provided (only for firm context)
        if branch_id and not is_switching_to_solo:
            try:
                from firms.models import Branch
                branch = Branch.objects.get(id=branch_id, firm_id=firm_id)
                membership.branch = branch
            except Branch.DoesNotExist:
                return Response({'error': 'Branch not found in this firm'}, status=status.HTTP_400_BAD_REQUEST)
        
        membership.save()
        
        # Sync to CustomUser for backward compatibility
        request.user.firm = membership.firm # Will be None if solo
        request.user.user_type = membership.user_type
        request.user.save()
        
        branch_info = f" (Branch: {membership.branch.branch_name})" if (not is_switching_to_solo and membership.branch) else ""
        log_audit(request.user, 'switch_firm', f'Switched active firm to {firm_name_display}{branch_info}')
        
        # Return enriched membership list
        all_memberships = UserFirmRoleSerializer(request.user.firm_memberships.all(), many=True).data
        
        return Response({
            'message': f'Switched to {firm_name_display}{branch_info}',
            'user': CustomUserSerializer(request.user).data,
            'available_firms': all_memberships,
            'active_firm_id': str(membership.firm.id) if membership.firm else None
        })
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='change_password')
    def change_password(self, request):
        """Change password for logged-in user"""
        serializer = ChangePasswordSerializer(data=request.data)
        if serializer.is_valid():
            user = request.user
            if not user.check_password(serializer.validated_data['old_password']):
                return Response(
                    {'error': 'Old password is incorrect'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            user.set_password(serializer.validated_data['new_password'])
            user.save()
            log_audit(user, 'change_password', 'User changed password')
            
            return Response({'message': 'Password changed successfully'})
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='assign_paralegal')
    def assign_paralegal(self, request):
        """Assign a paralegal to an advocate"""
        from .models import AdvocateParalegalAssignment
        from .serializers import AdvocateParalegalAssignmentSerializer
        
        user = request.user
        paralegal_id = request.data.get('paralegal_id')
        advocate_id = request.data.get('advocate_id')
        
        # If advocate is making the request, they can only assign to themselves
        if user.user_type == 'advocate':
            advocate_id = user.id
        elif user.user_type not in ['super_admin', 'admin']:
            return Response(
                {'error': 'Only Advocate, Super Admin, or Admin can assign paralegals'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        if not paralegal_id:
            return Response({'error': 'paralegal_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        if not advocate_id:
            return Response({'error': 'advocate_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            paralegal = CustomUser.objects.get(id=paralegal_id, user_type='paralegal')
            advocate = CustomUser.objects.get(id=advocate_id, user_type='advocate')
        except CustomUser.DoesNotExist:
            return Response({'error': 'Paralegal or Advocate not found'}, status=status.HTTP_404_NOT_FOUND)
        
        firm = user.firm
        if not firm:
            return Response({'error': 'You must be associated with a firm'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Check if both are in the same firm
        if not UserFirmRole.objects.filter(user=paralegal, firm=firm).exists():
            return Response({'error': 'Paralegal is not part of your firm'}, status=status.HTTP_400_BAD_REQUEST)
        
        if not UserFirmRole.objects.filter(user=advocate, firm=firm).exists():
            return Response({'error': 'Advocate is not part of your firm'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Create or update assignment
        assignment, created = AdvocateParalegalAssignment.objects.get_or_create(
            advocate=advocate,
            paralegal=paralegal,
            firm=firm,
            defaults={'assigned_by': user, 'is_active': True}
        )
        
        if not created:
            assignment.is_active = True
            assignment.assigned_by = user
            assignment.save()
        
        log_audit(user, 'assign_paralegal', f'Assigned {paralegal.get_full_name()} to {advocate.get_full_name()}')
        
        serializer = AdvocateParalegalAssignmentSerializer(assignment)
        return Response({
            'assignment': serializer.data,
            'message': f'Paralegal assigned successfully'
        }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='unassign_paralegal')
    def unassign_paralegal(self, request):
        """Unassign a paralegal from an advocate"""
        from .models import AdvocateParalegalAssignment
        
        user = request.user
        assignment_id = request.data.get('assignment_id')
        
        if not assignment_id:
            return Response({'error': 'assignment_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            assignment = AdvocateParalegalAssignment.objects.get(id=assignment_id)
        except AdvocateParalegalAssignment.DoesNotExist:
            return Response({'error': 'Assignment not found'}, status=status.HTTP_404_NOT_FOUND)
        
        # Check permissions
        if user.user_type == 'advocate' and assignment.advocate.id != user.id:
            return Response({'error': 'You can only unassign paralegals from yourself'}, status=status.HTTP_403_FORBIDDEN)
        elif user.user_type not in ['advocate', 'super_admin', 'admin']:
            return Response({'error': 'Insufficient permissions'}, status=status.HTTP_403_FORBIDDEN)
        
        assignment.is_active = False
        assignment.save()
        
        log_audit(user, 'unassign_paralegal', f'Unassigned {assignment.paralegal.get_full_name()} from {assignment.advocate.get_full_name()}')
        
        return Response({'message': 'Paralegal unassigned successfully'}, status=status.HTTP_200_OK)
    
    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_name='my_paralegals')
    def my_paralegals(self, request):
        """Get paralegals assigned to the logged-in advocate"""
        from .models import AdvocateParalegalAssignment
        from .serializers import AdvocateParalegalAssignmentSerializer
        
        user = request.user
        
        if user.user_type != 'advocate':
            return Response({'error': 'Only advocates can view their assigned paralegals'}, status=status.HTTP_403_FORBIDDEN)
        
        assignments = AdvocateParalegalAssignment.objects.filter(
            advocate=user,
            is_active=True
        )
        
        # Search
        search = request.query_params.get('search', None)
        if search:
            assignments = assignments.filter(
                Q(paralegal__first_name__icontains=search) |
                Q(paralegal__last_name__icontains=search) |
                Q(paralegal__email__icontains=search) |
                Q(paralegal__phone_number__icontains=search)
            )
        
        # Pagination
        from rest_framework.pagination import PageNumberPagination
        paginator = PageNumberPagination()
        paginator.page_size = 20
        result_page = paginator.paginate_queryset(assignments, request)
        serializer = AdvocateParalegalAssignmentSerializer(result_page, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_name='my_advocates')
    def my_advocates(self, request):
        """Get advocates that the logged-in paralegal is assigned to"""
        from .models import AdvocateParalegalAssignment
        from .serializers import AdvocateParalegalAssignmentSerializer
        
        user = request.user
        
        if user.user_type != 'paralegal':
            return Response({'error': 'Only paralegals can view their assigned advocates'}, status=status.HTTP_403_FORBIDDEN)
        
        assignments = AdvocateParalegalAssignment.objects.filter(
            paralegal=user,
            is_active=True
        )
        
        # Search
        search = request.query_params.get('search', None)
        if search:
            assignments = assignments.filter(
                Q(advocate__first_name__icontains=search) |
                Q(advocate__last_name__icontains=search) |
                Q(advocate__email__icontains=search) |
                Q(advocate__phone_number__icontains=search)
            )
        
        # Pagination
        from rest_framework.pagination import PageNumberPagination
        paginator = PageNumberPagination()
        paginator.page_size = 20
        result_page = paginator.paginate_queryset(assignments, request)
        serializer = AdvocateParalegalAssignmentSerializer(result_page, many=True)
        return paginator.get_paginated_response(serializer.data)
    
    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_name='all_advocates')
    def all_advocates(self, request):
        """Get all advocates across the platform (for Super Admin/Admin to add to their firm)"""
        user = request.user
        
        if user.user_type not in ['super_admin', 'admin', 'platform_owner']:
            return Response(
                {'error': 'Only Super Admin, Admin, or Platform Owner can view all advocates'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        # Branch admins cannot use the discovery endpoint to bypass their directory scope.
        if user.user_type == 'admin':
            advocates = self.get_queryset().filter(pk__in=UserFirmRole.objects.filter(firm=user.firm, user_type='advocate', is_active=True).values('user_id'))
        else:
            advocates = CustomUser.objects.filter(user_type='advocate')
        
        # If Super Admin/Admin, exclude advocates already in their firm
        if user.user_type == 'super_admin' and user.firm:
            # Get advocates not in this firm
            advocates_in_firm = UserFirmRole.objects.filter(
                firm=user.firm,
                user_type='advocate'
            ).values_list('user_id', flat=True)
            
            advocates = advocates.exclude(id__in=advocates_in_firm)
        
        # Search functionality
        search = request.query_params.get('search', None)
        if search:
            advocates = advocates.filter(
                Q(first_name__icontains=search) |
                Q(last_name__icontains=search) |
                Q(email__icontains=search) |
                Q(phone_number__icontains=search) |
                Q(bar_council_registration__icontains=search) |
                Q(city__icontains=search) |
                Q(state__icontains=search)
            )
        
        # Pagination
        from rest_framework.pagination import PageNumberPagination
        paginator = PageNumberPagination()
        paginator.page_size = 20
        result_page = paginator.paginate_queryset(advocates, request)
        serializer = CustomUserSerializer(result_page, many=True, context={'request': request})
        return paginator.get_paginated_response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def suspend_user(self, request, pk=None):
        """
        Suspend a user from a specific firm
        
        POST /api/accounts/users/{user_id}/suspend_user/
        Body: {
            "firm_id": "firm-uuid",  // Optional, defaults to current user's firm
            "reason": "Reason for suspension"
        }
        
        Permissions:
        - Platform Owner: Can suspend Partner Manager, Super Admin
        - Super Admin: Can suspend Admin, Advocate, Paralegal, Client (in their firm only)
        """
        current_user = request.user
        target_user = self.get_object()
        
        # Get firm_id from request or use current user's firm
        firm_id = request.data.get('firm_id')
        if firm_id:
            try:
                firm = Firm.objects.get(id=firm_id)
            except Firm.DoesNotExist:
                return Response({'error': 'Firm not found'}, status=status.HTTP_404_NOT_FOUND)
        else:
            firm = current_user.firm
            if not firm:
                return Response({
                    'error': 'You must specify a firm_id or be associated with a firm'
                }, status=status.HTTP_400_BAD_REQUEST)
        
        reason = request.data.get('reason', 'No reason provided')
        
        # Permission checks
        if current_user.user_type == 'platform_owner':
            # Platform Owner can suspend Partner Manager and Super Admin
            if target_user.user_type not in ['partner_manager', 'super_admin']:
                return Response({
                    'error': 'Platform Owner can only suspend Partner Manager or Super Admin'
                }, status=status.HTTP_403_FORBIDDEN)
        
        elif current_user.user_type == 'super_admin':
            # Super Admin can suspend Admin, Advocate, Paralegal, Client in their firm only
            if target_user.user_type not in ['admin', 'advocate', 'paralegal', 'client']:
                return Response({
                    'error': 'Super Admin can only suspend Admin, Advocate, Paralegal, or Client'
                }, status=status.HTTP_403_FORBIDDEN)
            
            # Must be in the same firm
            if firm != current_user.firm:
                return Response({
                    'error': 'You can only suspend users in your own firm'
                }, status=status.HTTP_403_FORBIDDEN)
        
        else:
            return Response({
                'error': 'You do not have permission to suspend users'
            }, status=status.HTTP_403_FORBIDDEN)
        
        # Check if target user is in the specified firm
        try:
            user_firm_role = UserFirmRole.objects.get(user=target_user, firm=firm)
        except UserFirmRole.DoesNotExist:
            return Response({
                'error': f'{target_user.get_full_name()} is not a member of {firm.firm_name}'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Suspend the user in this specific firm
        user_firm_role.is_active = False
        user_firm_role.save()
        
        # Log the suspension
        AuditLog.objects.create(
            user=current_user,
            firm=firm,
            action='user_suspended',
            resource_type='user',
            resource_id=str(target_user.id),
            details={
                'suspended_user': target_user.email,
                'suspended_by': current_user.email,
                'firm': firm.firm_name,
                'reason': reason,
                'user_type': target_user.user_type
            }
        )
        
        # Check if user has other active firms
        other_active_firms = UserFirmRole.objects.filter(
            user=target_user,
            is_active=True
        ).exclude(firm=firm).count()
        
        return Response({
            'message': f'{target_user.get_full_name()} suspended from {firm.firm_name}',
            'user': {
                'id': str(target_user.id),
                'name': target_user.get_full_name(),
                'email': target_user.email,
                'user_type': target_user.user_type
            },
            'firm': {
                'id': str(firm.id),
                'name': firm.firm_name
            },
            'suspended_in_firm': True,
            'has_other_active_firms': other_active_firms > 0,
            'other_active_firms_count': other_active_firms
        })
    
    @action(detail=True, methods=['post'])
    def activate_user(self, request, pk=None):
        """
        Activate a suspended user in a specific firm
        
        POST /api/accounts/users/{user_id}/activate_user/
        Body: {
            "firm_id": "firm-uuid"  // Optional, defaults to current user's firm
        }
        
        Permissions:
        - Platform Owner: Can activate Partner Manager, Super Admin
        - Super Admin: Can activate Admin, Advocate, Paralegal, Client (in their firm only)
        """
        current_user = request.user
        target_user = self.get_object()
        
        # Get firm_id from request or use current user's firm
        firm_id = request.data.get('firm_id')
        if firm_id:
            try:
                firm = Firm.objects.get(id=firm_id)
            except Firm.DoesNotExist:
                return Response({'error': 'Firm not found'}, status=status.HTTP_404_NOT_FOUND)
        else:
            firm = current_user.firm
            if not firm:
                return Response({
                    'error': 'You must specify a firm_id or be associated with a firm'
                }, status=status.HTTP_400_BAD_REQUEST)
        
        # Permission checks (same as suspend)
        if current_user.user_type == 'platform_owner':
            if target_user.user_type not in ['partner_manager', 'super_admin']:
                return Response({
                    'error': 'Platform Owner can only activate Partner Manager or Super Admin'
                }, status=status.HTTP_403_FORBIDDEN)
        
        elif current_user.user_type == 'super_admin':
            if target_user.user_type not in ['admin', 'advocate', 'paralegal', 'client']:
                return Response({
                    'error': 'Super Admin can only activate Admin, Advocate, Paralegal, or Client'
                }, status=status.HTTP_403_FORBIDDEN)
            
            if firm != current_user.firm:
                return Response({
                    'error': 'You can only activate users in your own firm'
                }, status=status.HTTP_403_FORBIDDEN)
        
        else:
            return Response({
                'error': 'You do not have permission to activate users'
            }, status=status.HTTP_403_FORBIDDEN)
        
        # Check if target user is in the specified firm
        try:
            user_firm_role = UserFirmRole.objects.get(user=target_user, firm=firm)
        except UserFirmRole.DoesNotExist:
            return Response({
                'error': f'{target_user.get_full_name()} is not a member of {firm.firm_name}'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Activate the user in this specific firm
        user_firm_role.is_active = True
        user_firm_role.save()
        
        # Log the activation
        AuditLog.objects.create(
            user=current_user,
            firm=firm,
            action='user_activated',
            resource_type='user',
            resource_id=str(target_user.id),
            details={
                'activated_user': target_user.email,
                'activated_by': current_user.email,
                'firm': firm.firm_name,
                'user_type': target_user.user_type
            }
        )
        
        return Response({
            'message': f'{target_user.get_full_name()} activated in {firm.firm_name}',
            'user': {
                'id': str(target_user.id),
                'name': target_user.get_full_name(),
                'email': target_user.email,
                'user_type': target_user.user_type
            },
            'firm': {
                'id': str(firm.id),
                'name': firm.firm_name
            },
            'active_in_firm': True
        })
    
    def update(self, request, *args, **kwargs):
        """Override update to handle phone number and email changes with verification"""
        import re
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        branch_update = None
        updates_branch = (
            'branch' in request.data
            and instance.user_type in ['admin', 'advocate', 'paralegal', 'client']
            and (instance.firm_id or request.data.get('branch')
                 or instance.firm_memberships.filter(is_active=True, firm__isnull=False).exists())
        )
        if updates_branch:
            viewer = request.user
            if viewer.user_type not in ['platform_owner', 'super_admin', 'admin']:
                return Response({'error': 'Only firm administrators can assign branches.'}, status=403)
            if viewer.user_type == 'admin' and instance.user_type == 'admin':
                return Response({'error': 'Only a Firm Owner can assign admin branches.'}, status=403)
            firm_id = instance.firm_id if viewer.user_type == 'platform_owner' else viewer.firm_id
            if not firm_id or (instance.firm_id != firm_id and not instance.firm_memberships.filter(firm_id=firm_id, is_active=True).exists()):
                return Response({'error': 'This user does not belong to your firm.'}, status=400)
            branch_field = serializers.PrimaryKeyRelatedField(queryset=Branch.objects.filter(firm_id=firm_id, is_active=True), allow_null=True)
            branch = branch_field.run_validation(request.data.get('branch') or None)
            if viewer.user_type == 'admin':
                current = instance.firm_memberships.filter(firm_id=firm_id, is_active=True).first()
                if not current or current.branch_id != getattr(branch, 'pk', None):
                    return Response({'error': 'Only a Firm Owner can change branch assignments.'}, status=403)
            branch_update = (firm_id, branch)
        
        # 1. Check if phone number is being changed
        new_phone = request.data.get('phone_number')
        if new_phone:
            clean_new_phone = re.sub(r'\D', '', str(new_phone))
            clean_old_phone = re.sub(r'\D', '', str(instance.phone_number or ''))
            if clean_new_phone and clean_new_phone != clean_old_phone:
                phone_verified = str(request.data.get('phone_verified', '')).lower() in ['true', '1']
                if phone_verified:
                    try:
                        otp_record = OTPVerification.objects.filter(
                            user=instance,
                            otp_type='phone',
                            is_verified=True
                        ).latest('created_at')
                        if (timezone.now() - otp_record.created_at).total_seconds() <= 3600:
                            instance.is_phone_verified = True
                            otp_record.delete()
                        else:
                            instance.is_phone_verified = False
                    except OTPVerification.DoesNotExist:
                        instance.is_phone_verified = False
                else:
                    instance.is_phone_verified = False

        # 2. Check if email address is being changed
        new_email = request.data.get('email')
        if new_email and new_email.strip().lower() != (instance.email or '').strip().lower():
            email_verified = str(request.data.get('email_verified', '')).lower() in ['true', '1']
            if email_verified:
                try:
                    otp_record = OTPVerification.objects.filter(
                        user=instance,
                        otp_type='email',
                        is_verified=True
                    ).latest('created_at')
                    if (timezone.now() - otp_record.created_at).total_seconds() <= 3600:
                        instance.is_email_verified = True
                        otp_record.delete()
                    else:
                        instance.is_email_verified = False
                except OTPVerification.DoesNotExist:
                    instance.is_email_verified = False
            else:
                instance.is_email_verified = False
        
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            self.perform_update(serializer)
            if branch_update:
                firm_id, branch = branch_update
                membership, created = UserFirmRole.objects.get_or_create(user=instance, firm_id=firm_id, defaults={'branch': branch, 'user_type': instance.user_type})
                if not created:
                    membership.branch = branch
                    membership.save(update_fields=['branch', 'updated_at'])
                instance._prefetched_objects_cache = {}
        
        return Response(serializer.data)
    
    def partial_update(self, request, *args, **kwargs):
        """Override partial_update to use custom update logic"""
        kwargs['partial'] = True
        return self.update(request, *args, **kwargs)


class AuthenticationViewSet(viewsets.ViewSet):
    permission_classes = [permissions.AllowAny]
    
    @action(detail=False, methods=['post'], url_name='login_username_password')
    def login_username_password(self, request):
        """Login with username/email and password"""
        try:
            serializer = UsernamePasswordLoginSerializer(data=request.data)
            if serializer.is_valid():
                user = serializer.validated_data['user']
                token, _ = Token.objects.get_or_create(user=user)
                
                user.last_login_at = timezone.now()
                user.save()
                
                log_audit(user, 'login', 'Login via username/password')
                
                return Response({
                    'token': token.key,
                    'user': CustomUserSerializer(user).data
                })
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response(
                {'error': f'Login failed: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    @action(detail=False, methods=['post'], url_name='send_otp')
    def send_otp(self, request):
        """Request OTP for phone login (Aliased to send-otp)"""
        serializer = PhoneOTPLoginSerializer(data=request.data)
        if serializer.is_valid():
            phone_number = serializer.validated_data['phone_number']
            try:
                user = CustomUser.objects.get(phone_number=phone_number)
            except CustomUser.DoesNotExist:
                return Response({'error': 'User not found with this phone number'}, status=status.HTTP_404_NOT_FOUND)
            
            if getattr(settings, 'OTP_TEST_MODE', False):
                otp_code = settings.OTP_TEST_CODE
            else:
                otp_code = generate_otp()
            
            otp_obj = OTPVerification.objects.create(
                user=user,
                otp_type='phone',
                otp_code=otp_code,
                expires_at=timezone.now() + timedelta(minutes=10)
            )
            
            send_otp_sms(phone_number, otp_code)
            
            log_audit(user, 'otp_sent', f'OTP sent to phone: {phone_number}')
            
            return Response({
                'success': True,
                'message': 'OTP sent to your phone',
                'data': {
                    'otp_id': str(otp_obj.id),
                    'expires_in_minutes': 10
                }
            })
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='request_email_otp')
    def request_email_otp(self, request):
        """Request OTP for email login or email verification"""
        from django.core.validators import validate_email as django_validate_email
        from django.core.exceptions import ValidationError
        
        email = request.data.get('email')
        if not email:
            return Response({'error': 'Email is required'}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            django_validate_email(email)
        except ValidationError:
            return Response({'error': 'Please enter a valid email address'}, status=status.HTTP_400_BAD_REQUEST)

        if request.user and request.user.is_authenticated:
            user = request.user
            existing = CustomUser.objects.filter(email=email).exclude(id=user.id).first()
            if existing:
                return Response({'error': 'An account with this email address already exists'}, status=status.HTTP_400_BAD_REQUEST)
        else:
            try:
                user = CustomUser.objects.get(email=email)
            except CustomUser.DoesNotExist:
                return Response({'error': 'Email not found. Please enter a valid registered email address'}, status=status.HTTP_404_NOT_FOUND)
        
        if getattr(settings, 'OTP_TEST_MODE', False):
            otp_code = getattr(settings, 'OTP_TEST_CODE', '999999')
        else:
            otp_code = generate_otp()
        
        otp_obj = OTPVerification.objects.create(
            user=user,
            otp_type='email',
            otp_code=otp_code,
            expires_at=timezone.now() + timedelta(minutes=10)
        )
        
        send_otp_email(email, otp_code)
        
        log_audit(user, 'otp_sent', f'OTP sent to email: {email}')
        
        message = f'OTP sent to {email}'
        if getattr(settings, 'OTP_TEST_MODE', False):
            message += ' (TEST MODE: Use 999999)'

        return Response({
            'success': True,
            'message': message,
            'data': {
                'otp_id': str(otp_obj.id),
                'expires_in_minutes': 10
            }
        })
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='verify_otp')
    def verify_otp(self, request):
        """Verify OTP and mark email/phone as verified"""
        serializer = OTPVerifySerializer(data=request.data)
        if serializer.is_valid():
            phone_number = serializer.validated_data.get('phone_number')
            email = serializer.validated_data.get('email')
            otp_code = serializer.validated_data['otp_code']
            
            if request.user and request.user.is_authenticated:
                user = request.user
                otp_type = 'phone' if phone_number and not email else 'email'
            elif phone_number:
                try:
                    user = CustomUser.objects.get(phone_number=phone_number)
                except CustomUser.DoesNotExist:
                    return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)
                otp_type = 'phone'
            else:
                try:
                    user = CustomUser.objects.get(email=email)
                except CustomUser.DoesNotExist:
                    return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)
                otp_type = 'email'
            
            try:
                otp_obj = OTPVerification.objects.filter(
                    user=user,
                    otp_type=otp_type,
                    is_verified=False
                ).latest('created_at')
                
                if otp_obj.is_expired():
                    return Response(
                        {'error': 'OTP has expired'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                if otp_obj.attempts >= otp_obj.max_attempts:
                    return Response(
                        {'error': 'Maximum OTP attempts exceeded'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                # Check OTP code (or TEST MODE 999999)
                is_test_otp = getattr(settings, 'OTP_TEST_MODE', False) and (otp_code == getattr(settings, 'OTP_TEST_CODE', '999999') or otp_code == '999999')
                if not is_test_otp and otp_obj.otp_code != otp_code:
                    otp_obj.attempts += 1
                    otp_obj.save()
                    return Response(
                        {'error': 'Invalid OTP'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                
                otp_obj.is_verified = True
                otp_obj.save()
                
                if otp_type == 'phone':
                    user.is_phone_verified = True
                else:
                    user.is_email_verified = True
                user.last_login_at = timezone.now()
                user.save()
                
                token, _ = Token.objects.get_or_create(user=user)
                
                log_audit(user, 'otp_verified', f'OTP verified via {otp_type}')
                
                success_message = f"{'Email' if otp_type == 'email' else 'Phone number'} verified successfully" if (request.user and request.user.is_authenticated) else 'Login successful'

                return Response({
                    'success': True,
                    'message': success_message,
                    'data': {
                        'access': token.key,
                        'user': CustomUserSerializer(user).data
                    }
                })
            
            except OTPVerification.DoesNotExist:
                return Response(
                    {'error': 'No OTP found'},
                    status=status.HTTP_400_BAD_REQUEST
                )
        
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['post'], url_name='set_password')
    def set_password(self, request):
        """Set password for users added by admin"""
        serializer = SetPasswordSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.validated_data['user']
            user.set_password(serializer.validated_data['password'])
            user.password_set = True
            user.save()
            
            LoginCredential.objects.get_or_create(
                user=user,
                defaults={'username': user.email}
            )
            
            log_audit(user, 'change_password', 'User set initial password')
            
            return Response({'message': 'Password set successfully'})
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='forgot_password_lookup')
    def forgot_password_lookup(self, request):
        """Lookup user by email or phone number for password recovery"""
        serializer = ForgotPasswordLookupSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        raw_id = serializer.validated_data['identifier'].strip()
        import re
        clean_phone = re.sub(r'\D', '', raw_id)
        
        user = CustomUser.objects.filter(
            Q(email__iexact=raw_id) | Q(username__iexact=raw_id)
        ).first()
        
        if not user and clean_phone:
            user = CustomUser.objects.filter(phone_number__endswith=clean_phone[-10:]).first()
            
        if not user:
            return Response(
                {'error': 'No active account found matching this email or phone number.'},
                status=status.HTTP_404_NOT_FOUND
            )
            
        masked_email = None
        if user.email:
            parts = user.email.split('@')
            name = parts[0]
            masked_name = name[0] + '***' + (name[-1] if len(name) > 1 else '')
            masked_email = f"{masked_name}@{parts[1]}"
            
        masked_phone = None
        if user.phone_number:
            p = user.phone_number
            masked_phone = p[:3] + '*****' + p[-4:] if len(p) >= 7 else p
            
        return Response({
            'found': True,
            'identifier': raw_id,
            'has_email': bool(user.email),
            'masked_email': masked_email,
            'has_phone': bool(user.phone_number),
            'masked_phone': masked_phone,
        })

    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='forgot_password_request_otp')
    def forgot_password_request_otp(self, request):
        """Send password recovery OTP via selected channel (email or phone)"""
        serializer = ForgotPasswordRequestOTPSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        raw_id = serializer.validated_data['identifier'].strip()
        channel = serializer.validated_data['channel']
        import re
        clean_phone = re.sub(r'\D', '', raw_id)
        
        user = CustomUser.objects.filter(
            Q(email__iexact=raw_id) | Q(username__iexact=raw_id)
        ).first()
        if not user and clean_phone:
            user = CustomUser.objects.filter(phone_number__endswith=clean_phone[-10:]).first()
            
        if not user:
            return Response(
                {'error': 'No account found matching this email or phone number.'},
                status=status.HTTP_404_NOT_FOUND
            )
            
        if channel == 'email' and not user.email:
            return Response({'error': 'This account does not have an associated email address.'}, status=status.HTTP_400_BAD_REQUEST)
        if channel == 'phone' and not user.phone_number:
            return Response({'error': 'This account does not have an associated phone number.'}, status=status.HTTP_400_BAD_REQUEST)

        if getattr(settings, 'OTP_TEST_MODE', False):
            otp_code = getattr(settings, 'OTP_TEST_CODE', '999999')
        else:
            otp_code = generate_otp()

        otp_obj = OTPVerification.objects.create(
            user=user,
            otp_type=channel,
            otp_code=otp_code,
            expires_at=timezone.now() + timedelta(minutes=10)
        )

        if channel == 'phone':
            send_otp_sms(user.phone_number, otp_code)
            destination = user.phone_number
        else:
            send_otp_email(user.email, otp_code)
            destination = user.email

        log_audit(user, 'forgot_password_otp_sent', f'Recovery OTP sent via {channel} to {destination}')

        return Response({
            'success': True,
            'message': f'Recovery verification code sent via {channel}.',
            'channel': channel,
            'destination': destination,
            'otp_id': str(otp_obj.id)
        })

    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='forgot_password_verify_otp')
    def forgot_password_verify_otp(self, request):
        """Verify recovery OTP code and return single-use password reset token"""
        serializer = ForgotPasswordVerifyOTPSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        raw_id = serializer.validated_data['identifier'].strip()
        channel = serializer.validated_data['channel']
        otp_code = serializer.validated_data['otp_code'].strip()
        import re
        clean_phone = re.sub(r'\D', '', raw_id)

        user = CustomUser.objects.filter(
            Q(email__iexact=raw_id) | Q(username__iexact=raw_id)
        ).first()
        if not user and clean_phone:
            user = CustomUser.objects.filter(phone_number__endswith=clean_phone[-10:]).first()

        if not user:
            return Response({'error': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)

        try:
            otp_obj = OTPVerification.objects.filter(
                user=user,
                otp_type=channel,
                is_verified=False
            ).latest('created_at')

            if otp_obj.is_expired():
                return Response({'error': 'Recovery code has expired. Please request a new one.'}, status=status.HTTP_400_BAD_REQUEST)

            if otp_obj.attempts >= otp_obj.max_attempts:
                return Response({'error': 'Maximum verification attempts exceeded. Please request a new recovery code.'}, status=status.HTTP_400_BAD_REQUEST)

            is_test_otp = getattr(settings, 'OTP_TEST_MODE', False) and (otp_code == getattr(settings, 'OTP_TEST_CODE', '999999') or otp_code == '999999')
            if not is_test_otp and otp_obj.otp_code != otp_code:
                otp_obj.attempts += 1
                otp_obj.save()
                return Response({'error': 'Invalid verification code.'}, status=status.HTTP_400_BAD_REQUEST)

            otp_obj.is_verified = True
            otp_obj.save()

            import uuid
            reset_token = f"reset-{uuid.uuid4()}"
            from django.core.cache import cache
            cache.set(f"pwd_reset_token_{reset_token}", str(user.id), timeout=900)

            return Response({
                'success': True,
                'message': 'OTP verified successfully.',
                'reset_token': reset_token
            })
        except OTPVerification.DoesNotExist:
            return Response({'error': 'No recovery OTP request found. Please request a new one.'}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], permission_classes=[permissions.AllowAny], url_name='forgot_password_reset')
    def forgot_password_reset(self, request):
        """Set new password using verified reset token"""
        serializer = ForgotPasswordResetSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        reset_token = serializer.validated_data['reset_token']
        new_password = serializer.validated_data['new_password']
        
        from django.core.cache import cache
        user_id = cache.get(f"pwd_reset_token_{reset_token}")

        if not user_id:
            return Response({'error': 'Invalid or expired password reset session. Please request a new OTP.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            user = CustomUser.objects.get(id=user_id)
            user.set_password(new_password)
            user.password_set = True
            user.save()

            cache.delete(f"pwd_reset_token_{reset_token}")

            log_audit(user, 'forgot_password_reset_success', 'Password reset successfully via recovery OTP')

            return Response({
                'success': True,
                'message': 'Password reset successfully! You can now log in with your new password.'
            })
        except CustomUser.DoesNotExist:
            return Response({'error': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)
    
    @action(detail=False, methods=['post'], permission_classes=[permissions.IsAuthenticated], url_name='logout')
    def logout(self, request):
        """Logout user"""
        user = request.user
        log_audit(user, 'logout', 'User logged out')
        
        try:
            request.user.auth_token.delete()
        except:
            pass
        
        return Response({'message': 'Logged out successfully'})

class UserInvitationViewSet(viewsets.ModelViewSet):
    """ViewSet for managing user invitations"""
    queryset = UserInvitation.objects.all()
    serializer_class = UserInvitationSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        user = self.request.user
        
        # Public actions should have access to the specific invitation
        if self.action in ['details', 'accept']:
            return UserInvitation.objects.all()
            
        if not user.is_authenticated:
            return UserInvitation.objects.none()
            
        if user.user_type == 'platform_owner':
            return UserInvitation.objects.all()
        elif user.user_type in ['super_admin', 'admin']:
            return UserInvitation.objects.filter(firm=user.firm)
        return UserInvitation.objects.filter(invited_user=user)
    
    def get_object(self):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied
        pk = self.kwargs.get('pk')
        try:
            obj = UserInvitation.objects.get(pk=pk)
        except UserInvitation.DoesNotExist:
            from django.http import Http404
            raise Http404
            
        # Permission check: AllowAny for specific public actions, otherwise keep restrictions
        if self.action in ['details', 'accept']:
            return obj
            
        if not self.get_queryset().filter(pk=pk).exists():
            raise DRFPermDenied("You do not have permission to access this resource.")
        return obj

    @action(detail=True, methods=['get'], permission_classes=[permissions.AllowAny])
    def details(self, request, pk=None):
        """Public endpoint to get invitation context (Firm name, Role)"""
        invitation = self.get_object()
        if invitation.status != 'pending':
            return Response({'error': f'This invitation is {invitation.status}'}, status=status.HTTP_400_BAD_REQUEST)
        
        if invitation.expires_at and invitation.expires_at < timezone.now():
            invitation.status = 'expired'
            invitation.save()
            return Response({'error': 'This invitation has expired'}, status=status.HTTP_400_BAD_REQUEST)
            
        return Response({
            'firm_name': invitation.firm.firm_name,
            'user_type': invitation.user_type,
            'user_type_display': invitation.get_user_type_display(),
            'email': invitation.email,
            'first_name': invitation.invited_user.first_name if invitation.invited_user else ""
        })

    @action(detail=True, methods=['post'], permission_classes=[permissions.AllowAny])
    def accept(self, request, pk=None):
        """Public endpoint to finalize registration and accept invitation"""
        invitation = self.get_object()
        if invitation.status != 'pending':
            return Response({'error': 'Invitation is no longer pending'}, status=status.HTTP_400_BAD_REQUEST)
            
        data = request.data
        password = data.get('password')
        
        if not password or len(password) < 8:
            return Response({'error': 'Valid password is required (min 8 chars)'}, status=status.HTTP_400_BAD_REQUEST)
            
        user = invitation.invited_user
        if not user:
            # If invitation was generic/email-only, create user now
            # (Note: Current add_user logic creates a stub user, so we usually have one)
            return Response({'error': 'User record not found. Please contact admin.'}, status=status.HTTP_404_NOT_FOUND)
        
        # Update user details
        user.first_name = data.get('first_name', user.first_name)
        user.last_name = data.get('last_name', user.last_name)
        user.set_password(password)
        user.password_set = True
        user.is_active = True
        user.save()
        
        # Mark invitation as accepted
        invitation.status = 'accepted'
        invitation.accepted_at = timezone.now()
        invitation.save()
        
        # Generate token for immediate login
        token, _ = Token.objects.get_or_create(user=user)
        
        log_audit(user, 'accept_invitation', f'Accepted invitation to {invitation.firm.firm_name}')
        
        return Response({
            'message': 'Account activated successfully',
            'token': token.key,
            'user': CustomUserSerializer(user).data
        })


class GlobalConfigurationViewSet(viewsets.ModelViewSet):
    """ViewSet for managing global configuration settings"""
    queryset = GlobalConfiguration.objects.all()
    serializer_class = GlobalConfigurationSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'patch', 'put']
    
    def get_permissions(self):
        """Allow public access to the public_settings and get_settings actions"""
        if self.action in ['public_settings', 'get_settings']:
            return [permissions.AllowAny()]
        return super().get_permissions()
    
    @action(detail=False, methods=['get'], url_path='settings')
    def get_settings(self, request):
        """Public endpoint to get trial settings for registration page"""
        try:
            config = GlobalConfiguration.get_settings()
            return Response({
                'is_free_trial_enabled': config.is_free_trial_enabled,
                'trial_period_days': config.trial_period_days
            })
        except Exception as e:
            return Response({
                'is_free_trial_enabled': True,
                'trial_period_days': 15
            })
    
    @action(detail=False, methods=['get'], url_path='public')
    def public_settings(self, request):
        """Public endpoint to get trial settings for registration page (alias)"""
        try:
            config = GlobalConfiguration.get_settings()
            return Response({
                'is_free_trial_enabled': config.is_free_trial_enabled,
                'trial_period_days': config.trial_period_days
            })
        except Exception as e:
            return Response({
                'is_free_trial_enabled': True,
                'trial_period_days': 15
            })
    
    def get_queryset(self):
        """Only platform owner can access"""
        if not self.request.user.is_authenticated:
            return GlobalConfiguration.objects.none()
        if self.request.user.user_type != 'platform_owner':
            return GlobalConfiguration.objects.none()
        return GlobalConfiguration.objects.all()
    
    def list(self, request):
        """Get current global settings"""
        if request.user.user_type != 'platform_owner':
            return Response(
                {'error': 'Only Platform Owner can view global settings'},
                status=403
            )
        
        try:
            config = GlobalConfiguration.get_settings()
            serializer = self.get_serializer(config)
            return Response(serializer.data)
        except Exception as e:
            return Response({
                'is_free_trial_enabled': True,
                'trial_period_days': 15,
                'note': 'Using fallback defaults'
            })
    
    def retrieve(self, request, pk=None):
        """Get specific config by ID"""
        if request.user.user_type != 'platform_owner':
            return Response(
                {'error': 'Only Platform Owner can view global settings'},
                status=403
            )
        
        config = GlobalConfiguration.get_settings()
        serializer = self.get_serializer(config)
        return Response(serializer.data)
    
    def partial_update(self, request, pk=None):
        """Update global settings"""
        if request.user.user_type != 'platform_owner':
            return Response(
                {'error': 'Only Platform Owner can update global settings'},
                status=403
            )
        
        try:
            config = GlobalConfiguration.get_settings()
            serializer = self.get_serializer(config, data=request.data, partial=True)
            
            if serializer.is_valid():
                serializer.save(updated_by=request.user)
                log_audit(
                    request.user,
                    'update_config',
                    f'Updated global configuration'
                )
                return Response(serializer.data)
            
            return Response(serializer.errors, status=400)
        except Exception as e:
            return Response(
                {'error': f'Failed to update settings: {str(e)}'},
                status=500
            )
    
    def update(self, request, pk=None):
        """Full update of global settings"""
        return self.partial_update(request, pk)


class FirmJoinLinkViewSet(viewsets.ModelViewSet):
    """ViewSet for managing generic firm join links"""
    queryset = FirmJoinLink.objects.all()
    serializer_class = FirmJoinLinkSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        
        # Public actions should have access to all links (validity is checked in the action)
        if self.action in ['details', 'join']:
            return FirmJoinLink.objects.all()
            
        if not user.is_authenticated:
            return FirmJoinLink.objects.none()
            
        if user.user_type == 'platform_owner':
            return FirmJoinLink.objects.all()
        elif user.user_type == 'super_admin':
            return FirmJoinLink.objects.filter(firm=user.firm)
        elif user.user_type in ['admin', 'advocate']:
            return FirmJoinLink.objects.filter(created_by=user, firm=user.firm)
        return FirmJoinLink.objects.none()

    def get_object(self):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied
        pk = self.kwargs.get('pk')
        try:
            obj = FirmJoinLink.objects.get(pk=pk)
        except FirmJoinLink.DoesNotExist:
            from django.http import Http404
            raise Http404
            
        # Public actions allow access to the object
        if self.action in ['details', 'join']:
            return obj
            
        if not self.get_queryset().filter(pk=pk).exists():
            raise DRFPermDenied("You do not have permission to access this resource.")
        return obj

    def perform_create(self, serializer):
        from rest_framework.exceptions import PermissionDenied as DRFPermDenied
        
        user = self.request.user
        if user.user_type not in ['platform_owner', 'super_admin', 'admin', 'advocate']:
            raise DRFPermDenied("Only admins and advocates can create join links")
        
        firm = user.firm
        # If Platform Owner, they can specify any firm
        if user.user_type == 'platform_owner' and 'firm' in self.request.data:
            firm_id = self.request.data.get('firm')
            try:
                firm = Firm.objects.get(pk=firm_id)
            except Firm.DoesNotExist:
                raise serializers.ValidationError({'firm': 'Invalid firm ID'})
        
        # Solo advocates (no firm) are allowed to create client join links
        if not firm and user.user_type != 'advocate':
            raise serializers.ValidationError({'firm': 'Firm is required'})
        
        # Advocates can only create client join links
        if user.user_type == 'advocate':
            user_type = serializer.validated_data.get('user_type')
            if user_type != 'client':
                raise DRFPermDenied("Advocates can only create client join links")

        allowed_roles = {
            'platform_owner': ['super_admin', 'admin', 'advocate', 'paralegal', 'client'],
            'super_admin': ['admin', 'advocate', 'paralegal', 'client', 'super_admin'],
            'admin': ['advocate', 'paralegal', 'client'],
            'advocate': ['client'],
        }
        if serializer.validated_data['user_type'] not in allowed_roles[user.user_type]:
            raise DRFPermDenied('You cannot invite this user role.')
        branch = serializer.validated_data.get('branch')
        if user.user_type in ['admin', 'advocate']:
            membership = UserFirmRole.objects.filter(user=user, firm=firm, is_active=True).select_related('branch').first() if firm else None
            branch = membership.branch if membership else None
        if branch and (branch.firm_id != getattr(firm, 'pk', None) or not branch.is_active):
            raise serializers.ValidationError({'branch': 'Select an active branch belonging to this firm.'})

        serializer.save(created_by=user, firm=firm, branch=branch)
        firm_label = firm.firm_name if firm else "solo advocate"
        log_audit(user, 'create_join_link', f"Created {serializer.validated_data.get('user_type')} join link for {firm_label}")

    def perform_update(self, serializer):
        user = self.request.user
        if user.user_type in ['admin', 'advocate']:
            if serializer.validated_data.get('user_type', serializer.instance.user_type) != serializer.instance.user_type:
                raise serializers.ValidationError({'user_type': 'Create a new invitation to change its role.'})
            membership = UserFirmRole.objects.filter(user=user, firm=user.firm, is_active=True).select_related('branch').first() if user.firm_id else None
            branch = membership.branch if membership else None
            if branch and (not branch.is_active or branch.firm_id != user.firm_id):
                raise serializers.ValidationError({'branch': 'Your assigned branch is unavailable.'})
            serializer.save(branch=branch)
        else:
            serializer.save()

    @action(detail=True, methods=['get'], permission_classes=[permissions.AllowAny], authentication_classes=[])
    def details(self, request, pk=None):
        """Public endpoint to get join link details (firm name, role)"""
        link = self.get_object()
        if not link.is_valid():
            return Response({
                'error': 'This link is invalid, expired, or has reached maximum uses',
                'is_valid': False
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Handle solo advocates (no firm)
        if link.firm:
            firm_name = link.firm.firm_name
        else:
            # For solo advocates, show the advocate's name instead of "Solo Advocate"
            advocate_name = link.created_by.get_full_name() if link.created_by else "Independent Advocate"
            firm_name = f"{advocate_name}'s Practice"
        
        return Response({
            'firm_name': firm_name,
            'branch': str(link.branch_id) if link.branch_id else None,
            'branch_name': link.branch.branch_name if link.branch_id else None,
            'user_type': link.user_type,
            'user_type_display': link.get_user_type_display(),
            'expires_at': link.expires_at,
            'max_uses': link.max_uses,
            'usage_count': link.usage_count,
            'is_valid': True
        })

    @action(detail=True, methods=['post'], permission_classes=[permissions.AllowAny], authentication_classes=[])
    @transaction.atomic
    def join(self, request, pk=None):
        """Public endpoint for a user to join a firm via generic link"""
        link = self.get_object()
        # Lock the invitation so concurrent registrations cannot exceed its usage limit.
        link = FirmJoinLink.objects.select_for_update().get(pk=link.pk)
        if not link.is_valid():
            return Response({'error': 'This link is no longer valid'}, status=status.HTTP_400_BAD_REQUEST)
        
        serializer = PublicJoinSerializer(data=request.data)
        if serializer.is_valid():
            data = serializer.validated_data
            
            # 1. Create the CustomUser
            user = CustomUser.objects.create_user(
                username=data['email'],
                email=data['email'],
                phone_number=data['phone_number'],
                first_name=data['first_name'],
                last_name=data['last_name'],
                password=data['password'],
                user_type=link.user_type,
                firm=link.firm,
                password_set=True
            )
            
            # 2. Create Login Credentials
            LoginCredential.objects.create(
                user=user,
                username=data['email']
            )
            
            # 3. Create User-Firm mapping (Membership)
            # Update the membership created by the user signal so the invitation branch is retained.
            membership, _ = UserFirmRole.objects.update_or_create(
                user=user,
                firm=link.firm,
                defaults={
                    'user_type': link.user_type,
                    'branch': link.branch,
                    'is_last_active': True
                }
            )
            
            # 4. If user is a client, create Client profile
            if link.user_type == 'client':
                from clients.models import Client
                
                # Assign to the advocate who created the link (if they're an advocate)
                assigned_advocate = None
                if link.created_by and link.created_by.user_type == 'advocate':
                    assigned_advocate = link.created_by
                
                Client.objects.create(
                    firm=link.firm,
                    first_name=data['first_name'],
                    last_name=data['last_name'],
                    email=data['email'],
                    phone_number=data['phone_number'],
                    user_account=user,
                    assigned_advocate=assigned_advocate
                )
            
            # 5. Increment usage count on the link atomically
            link.usage_count = F('usage_count') + 1
            link.save()
            
            # 6. Generate Auth Token
            token, _ = Token.objects.get_or_create(user=user)
            
            firm_name = link.firm.firm_name if link.firm else "Solo Practice"
            log_audit(user, 'join_via_link', f"Joined {firm_name} via generic link as {link.get_user_type_display()}")
            
            return Response({
                'message': f"Welcome! You have successfully joined {firm_name}",
                'token': token.key,
                'user': CustomUserSerializer(user).data
            }, status=status.HTTP_201_CREATED)
            
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
