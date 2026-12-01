"""
PDF-Style Court Form Templates
Supports A4-sized document templates with pre-written legal content
"""
from django.db import models
import uuid
import json


class CourtFormTemplate(models.Model):
    """
    PDF-style court form templates with A4 layout
    Contains pre-written legal content with fillable fields
    """
    CATEGORY_CHOICES = [
        ('bail_bond', 'Bail Bond'),
        ('vakalatnama', 'Vakalatnama'),
        ('memo_appearance', 'Memorandum of Appearance'),
        ('affidavit', 'Affidavit'),
        ('petition', 'Petition'),
        ('application', 'Application'),
        ('notice', 'Notice'),
        ('undertaking', 'Undertaking'),
        ('surety_bond', 'Surety Bond'),
        ('drafting', 'Drafting Workspace'),
        ('other', 'Other'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255, help_text="e.g., Form No 45 Bail Bond")
    description = models.TextField(blank=True)
    category = models.CharField(max_length=50, choices=CATEGORY_CHOICES)
    
    # PDF-style content structure
    # This stores the complete document structure with sections, paragraphs, and fields
    content_structure = models.JSONField(
        default=dict,
        help_text="""
        JSON structure defining the document layout:
        {
            "page_size": "A4",
            "margins": {"top": 72, "right": 72, "bottom": 72, "left": 72},
            "sections": [
                {
                    "type": "header",
                    "content": "IN THE COURT OF...",
                    "style": {"align": "center", "bold": true, "size": 14}
                },
                {
                    "type": "paragraph",
                    "content": "This is to certify that...",
                    "fields": [
                        {"name": "party_name", "placeholder": "[Party Name]", "position": 25}
                    ]
                },
                {
                    "type": "table",
                    "columns": ["Sr. No.", "Description", "Amount"],
                    "rows": 3,
                    "dynamic": true
                }
            ]
        }
        """
    )
    
    # Default field values (for auto-population from case data)
    default_field_mappings = models.JSONField(
        default=dict,
        help_text="""
        Maps template fields to case/client data:
        {
            "court_name": "case.court_name",
            "party_name": "client.full_name",
            "case_number": "case.case_number"
        }
        """
    )
    
    is_active = models.BooleanField(default=True)
    sequence = models.IntegerField(default=0, help_text="Ordering sequence for templates")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_form_templates'
    )
    
    class Meta:
        ordering = ['sequence', 'category', 'name']
        verbose_name = 'Court Form Template'
        verbose_name_plural = 'Court Form Templates'
    
    def __str__(self):
        return f"{self.name} ({self.get_category_display()})"


class FilledCourtForm(models.Model):
    """
    Instance of a filled court form for a specific case
    """
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('completed', 'Completed'),
        ('reviewed', 'Reviewed'),
        ('signed', 'Signed'),
        ('filed', 'Filed'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(
        CourtFormTemplate,
        on_delete=models.PROTECT,
        related_name='filled_forms'
    )
    case = models.ForeignKey(
        'cases.Case',
        on_delete=models.CASCADE,
        related_name='court_forms'
    )
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='court_forms'
    )
    
    # Filled content (same structure as template but with filled values)
    filled_content = models.JSONField(
        default=dict,
        help_text="Complete document with filled values"
    )
    
    # Field values for easy access
    field_values = models.JSONField(
        default=dict,
        help_text="Key-value pairs of filled fields"
    )
    
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='draft')
    is_in_filing_pack = models.BooleanField(default=True)
    custom_sequence = models.IntegerField(default=0, help_text="Manual override for document ordering")
    annexure = models.CharField(max_length=100, blank=True, default='', help_text="Court annexure label, e.g. '1', '2 series', '3', or blank")
    document_date = models.DateField(null=True, blank=True, help_text="Date of court order, filing, or document")
    bookmark_group = models.CharField(max_length=150, blank=True, default='', help_text="Custom sub-bookmark or date folder label in master filing pack")
    
    # Signatures
    advocate_signed = models.BooleanField(default=False)
    advocate_signature_date = models.DateTimeField(null=True, blank=True)
    advocate_signature_image = models.ImageField(
        upload_to='signatures/advocate/',
        null=True,
        blank=True,
        help_text="Advocate's signature image"
    )
    
    client_signed = models.BooleanField(default=False)
    client_signature_date = models.DateTimeField(null=True, blank=True)
    client_signature_image = models.ImageField(
        upload_to='signatures/client/',
        null=True,
        blank=True,
        help_text="Client's signature image"
    )
    
    # Digital Signatures (USB Token)
    is_digitally_signed = models.BooleanField(default=False)
    digital_signature_details = models.JSONField(
        default=dict,
        blank=True,
        help_text="Metadata about the USB token signature (serial, issuer, etc.)"
    )
    
    # Sharing
    is_shared_with_client = models.BooleanField(default=False)
    shared_at = models.DateTimeField(null=True, blank=True)
    
    # PDF generation
    generated_pdf = models.FileField(
        upload_to='court_forms/generated/',
        null=True,
        blank=True,
        help_text="Generated PDF file"
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_court_forms'
    )
    
    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Filled Court Form'
        verbose_name_plural = 'Filled Court Forms'
    
    def __str__(self):
        return f"{self.template.name} - {self.case.case_number}"



class DocumentTemplate(models.Model):
    """
    Original document template system (file-based)
    For backward compatibility with existing templates
    """
    CATEGORY_CHOICES = [
        ('ecourts', 'E-Courts Forms'),
        ('petition', 'Petitions'),
        ('application', 'Applications'),
        ('affidavit', 'Affidavits'),
        ('notice', 'Notices'),
        ('agreement', 'Agreements'),
        ('other', 'Other'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255, help_text="Template name (e.g., Vakalatnama Form)")
    description = models.TextField(blank=True, help_text="Description of the template")
    category = models.CharField(max_length=50, choices=CATEGORY_CHOICES, default='ecourts')
    template_file = models.FileField(upload_to='templates/', help_text="Original template file (PDF/DOCX)")
    file_size_kb = models.IntegerField(default=0, help_text="File size in KB")
    template_fields = models.JSONField(
        default=dict,
        blank=True,
        help_text="JSON defining fillable fields in the template"
    )
    is_active = models.BooleanField(default=True)
    is_public = models.BooleanField(
        default=True,
        help_text="If true, all advocates can use this template"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_templates'
    )
    
    class Meta:
        ordering = ['category', 'name']
        indexes = [
            models.Index(fields=['category', 'is_active']),
        ]
    
    def __str__(self):
        return f"{self.name} ({self.get_category_display()})"


class FilledTemplate(models.Model):
    """
    Original filled template system (file-based)
    For backward compatibility
    """
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('completed', 'Completed'),
        ('shared', 'Shared with Client'),
        ('signed', 'Signed'),
        ('filed', 'Filed'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(
        DocumentTemplate,
        on_delete=models.CASCADE,
        related_name='filled_instances'
    )
    case = models.ForeignKey(
        'cases.Case',
        on_delete=models.CASCADE,
        related_name='filled_templates',
        null=True,
        blank=True
    )
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        related_name='filled_templates'
    )
    firm = models.ForeignKey(
        'firms.Firm',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='filled_templates'
    )
    filled_data = models.JSONField(
        default=dict,
        help_text="Key-value pairs of filled fields"
    )
    generated_file = models.FileField(
        upload_to='filled_templates/',
        null=True,
        blank=True,
        help_text="Generated document file"
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='draft')
    is_shared_with_client = models.BooleanField(default=False)
    shared_at = models.DateTimeField(null=True, blank=True)
    
    # Signatures
    client_signed = models.BooleanField(default=False)
    client_signed_at = models.DateTimeField(null=True, blank=True)
    client_signature_image = models.ImageField(
        upload_to='signatures/client/',
        null=True,
        blank=True,
        help_text="Client's signature image"
    )
    
    advocate_signed = models.BooleanField(default=False)
    advocate_signed_at = models.DateTimeField(null=True, blank=True)
    advocate_signature_image = models.ImageField(
        upload_to='signatures/advocate/',
        null=True,
        blank=True,
        help_text="Advocate's signature image"
    )
    
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_filled_templates'
    )
    
    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['case', 'status']),
            models.Index(fields=['client', 'status']),
        ]
    
    def __str__(self):
        return f"{self.template.name} - {self.case.case_number}"


class CaseSignature(models.Model):
    """
    Saved signature or stamp image associated with a specific case.
    Scoped strictly to that case so different cases have isolated signatures.
    """
    SIGNATURE_TYPE_CHOICES = [
        ('advocate', 'Advocate Signature'),
        ('client', 'Client / Deponent Signature'),
        ('witness', 'Witness Signature'),
        ('co_counsel', 'Co-Counsel Signature'),
        ('notary_seal', 'Notary / Seal Stamp'),
        ('custom', 'Custom Signature / Stamp'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    case = models.ForeignKey(
        'cases.Case',
        on_delete=models.CASCADE,
        related_name='case_signatures'
    )
    name = models.CharField(
        max_length=255,
        help_text="Name / Title of this signature (e.g. 'Advocate Primary', 'Client - Rahul', 'Official Notary Stamp')"
    )
    signature_type = models.CharField(
        max_length=50,
        choices=SIGNATURE_TYPE_CHOICES,
        default='advocate'
    )
    image = models.ImageField(
        upload_to='signatures/cases/',
        help_text="Signature / Stamp image file uploaded to CDN / backend storage"
    )
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_case_signatures'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Case Signature'
        verbose_name_plural = 'Case Signatures'
        indexes = [
            models.Index(fields=['case', 'created_at']),
        ]

    def __str__(self):
        return f"{self.name} - Case {self.case_id}"


class PersonalizedTemplate(models.Model):
    """
    Customized / Personalized document templates created by users (Advocates/Admins).
    Users can create templates of any type (Affidavit, Legal Notice, Petition, Agreement, or any custom type).
    Content can be edited with rich text and variables, and optionally added directly to the case's All Documents tab.
    """
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('completed', 'Completed'),
        ('added_to_documents', 'Added to All Documents'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    case = models.ForeignKey(
        'cases.Case',
        on_delete=models.CASCADE,
        related_name='personalized_templates',
        null=True,
        blank=True
    )
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='personalized_templates'
    )
    firm = models.ForeignKey(
        'firms.Firm',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='personalized_templates'
    )
    title = models.CharField(max_length=255, help_text="Template title, e.g. Special Power of Attorney")
    template_type = models.CharField(max_length=100, default='custom', help_text="Category/Type or 'custom'")
    custom_type_name = models.CharField(max_length=100, blank=True, default='', help_text="User-specified type if custom")
    description = models.TextField(blank=True, default='')
    content = models.TextField(blank=True, default='', help_text="Document HTML or text content")
    fields = models.JSONField(default=list, blank=True, help_text="List of variable definitions")
    field_values = models.JSONField(default=dict, blank=True, help_text="Filled variable values for this case")
    status = models.CharField(max_length=30, default='draft', choices=STATUS_CHOICES)
    is_added_to_all_docs = models.BooleanField(default=False, help_text="Flag indicating if added to case All Documents")
    generated_document = models.ForeignKey(
        'documents.UserDocument',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='source_personalized_templates'
    )
    created_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_personalized_templates'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Personalized Template'
        verbose_name_plural = 'Personalized Templates'
        indexes = [
            models.Index(fields=['case', 'created_at']),
        ]

    def __str__(self):
        type_str = self.custom_type_name if self.template_type == 'custom' and self.custom_type_name else self.template_type
        return f"{self.title} ({type_str})"

