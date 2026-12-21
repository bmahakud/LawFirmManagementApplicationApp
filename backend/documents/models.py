
from django.db import models
from django.utils import timezone
import uuid


class UserDocument(models.Model):
    """Store user documents for verification - Soft delete enabled"""
    
    DOCUMENT_TYPE_CHOICES = [
        # Identity Documents
        ('aadhar', 'Aadhar Card'),
        ('pan', 'PAN Card'),
        ('passport', 'Passport'),
        ('driving_license', 'Driving License'),
        ('voter_id', 'Voter ID Card'),
        ('ration_card', 'Ration Card'),
        
        # Certificates
        ('birth_certificate', 'Birth Certificate'),
        ('death_certificate', 'Death Certificate'),
        ('marriage_certificate', 'Marriage Certificate'),
        ('divorce_certificate', 'Divorce Certificate'),
        ('domicile_certificate', 'Domicile Certificate'),
        ('caste_certificate', 'Caste Certificate'),
        ('income_certificate', 'Income Certificate'),
        ('residence_certificate', 'Residence Certificate'),
        ('character_certificate', 'Character Certificate'),
        ('bar_certificate', 'Bar Council Certificate'),
        ('medical_certificate', 'Medical Certificate'),
        ('disability_certificate', 'Disability Certificate'),
        
        # Educational Documents
        ('degree', 'Educational Degree'),
        ('marksheet', 'Marksheet'),
        ('transfer_certificate', 'Transfer Certificate'),
        ('migration_certificate', 'Migration Certificate'),
        ('provisional_certificate', 'Provisional Certificate'),
        
        # Financial Documents
        ('bank_statement', 'Bank Statement'),
        ('salary_slip', 'Salary Slip'),
        ('itr', 'Income Tax Return'),
        ('form_16', 'Form 16'),
        ('invoice', 'Invoice'),
        ('receipt', 'Receipt'),
        ('cheque', 'Cheque Copy'),
        ('loan_documents', 'Loan Documents'),
        
        # Property Documents
        ('property_documents', 'Property Documents'),
        ('sale_deed', 'Sale Deed'),
        ('lease_agreement', 'Lease Agreement'),
        ('rent_agreement', 'Rent Agreement'),
        ('property_tax_receipt', 'Property Tax Receipt'),
        ('encumbrance_certificate', 'Encumbrance Certificate'),
        ('mutation_certificate', 'Mutation Certificate'),
        
        # Legal Documents
        ('fir', 'FIR (First Information Report)'),
        ('petition', 'Petition'),
        ('plaint', 'Plaint'),
        ('written_statement', 'Written Statement'),
        ('evidence', 'Evidence'),
        ('order', 'Court Order'),
        ('judgment', 'Judgment'),
        ('decree', 'Decree'),
        ('agreement', 'Agreement'),
        ('affidavit', 'Affidavit'),
        ('notice', 'Legal Notice'),
        ('contract', 'Contract'),
        ('mou', 'Memorandum of Understanding (MOU)'),
        ('power_of_attorney', 'Power of Attorney'),
        ('vakalatnama', 'Vakalatnama'),
        ('bail_bond', 'Bail Bond'),
        ('surety_bond', 'Surety Bond'),
        ('undertaking', 'Undertaking'),
        ('indemnity_bond', 'Indemnity Bond'),
        
        # Medical & Police Documents
        ('medical_report', 'Medical Report'),
        ('prescription', 'Medical Prescription'),
        ('discharge_summary', 'Hospital Discharge Summary'),
        ('police_report', 'Police Report'),
        ('police_verification', 'Police Verification'),
        ('noc', 'No Objection Certificate (NOC)'),
        
        # Employment Documents
        ('appointment_letter', 'Appointment Letter'),
        ('experience_certificate', 'Experience Certificate'),
        ('relieving_letter', 'Relieving Letter'),
        ('employment_contract', 'Employment Contract'),
        
        # Witness & Statements
        ('witness_statement', 'Witness Statement'),
        ('dying_declaration', 'Dying Declaration'),
        ('confession', 'Confession Statement'),
        
        # Business Documents
        ('gst_certificate', 'GST Certificate'),
        ('trade_license', 'Trade License'),
        ('partnership_deed', 'Partnership Deed'),
        ('incorporation_certificate', 'Certificate of Incorporation'),
        ('board_resolution', 'Board Resolution'),
        
        # Miscellaneous
        ('correspondence', 'Correspondence'),
        ('email', 'Email Communication'),
        ('sms', 'SMS/Text Message'),
        ('audio_transcript', 'Audio Transcript'),
        ('video_evidence', 'Video Evidence'),
        ('photograph', 'Photograph'),
        ('screenshot', 'Screenshot'),
        ('application', 'Application'),
        ('complaint', 'Complaint'),
        ('reply', 'Reply'),
        ('rejoinder', 'Rejoinder'),
        ('other', 'Other Document'),

        # Personalized Templates & Court Forms
        ('personalized_document', 'Personalized Document'),
        ('court_form', 'Court Form'),

        # Drafting & Research (Docu Mind)
        ('drafting', 'Drafting (Docu Mind)'),
        ('research_notes', 'Research Notes'),
        ('case_draft', 'Case Draft'),
    ]
    
    VERIFICATION_STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('verified', 'Verified'),
        ('rejected', 'Rejected'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Relationships
    uploaded_by = models.ForeignKey(
        'accounts.CustomUser', 
        on_delete=models.CASCADE, 
        related_name='uploaded_documents',
        null=True,
        blank=True,
        help_text="User who uploaded this document"
    )
    firm = models.ForeignKey(
        'firms.Firm', 
        on_delete=models.CASCADE, 
        related_name='firm_documents',
        null=True,
        blank=True,
        help_text="Firm this document belongs to"
    )
    client = models.ForeignKey(
        'clients.Client',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='client_documents',
        help_text="Client this document is related to"
    )
    case = models.ForeignKey(
        'cases.Case', 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True, 
        related_name='case_documents',
        help_text="Case this document is related to"
    )
    
    # Document details
    document_type = models.CharField(max_length=50, choices=DOCUMENT_TYPE_CHOICES)
    document_category = models.CharField(max_length=50, blank=True, null=True, help_text="Custom category for grouping")
    document_title = models.CharField(max_length=255, blank=True, null=True, help_text="Title/name of the document")
    document_number = models.CharField(max_length=100, blank=True, null=True, help_text="Document reference number")
    document_file = models.FileField(upload_to='documents/%Y/%m/%d/')
    description = models.TextField(blank=True, null=True, help_text="Description or notes about the document")
    
    # Verification
    verification_status = models.CharField(
        max_length=20, 
        choices=VERIFICATION_STATUS_CHOICES, 
        default='pending'
    )
    verified_by = models.ForeignKey(
        'accounts.CustomUser', 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True,
        related_name='verified_documents'
    )
    verification_notes = models.TextField(blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    
    # Section placement flags (All Documents vs Other Documents)
    is_in_all_documents = models.BooleanField(default=True, help_text="Visible in All Documents tab")
    is_in_other_documents = models.BooleanField(default=False, help_text="Visible in Other Documents tab")
    is_copied = models.BooleanField(default=False, help_text="Flag indicating if this document was created via Copy")
    
    # Soft delete - documents are never actually deleted
    is_deleted = models.BooleanField(default=False, help_text="Soft delete flag")
    deleted_at = models.DateTimeField(null=True, blank=True)
    deleted_by = models.ForeignKey(
        'accounts.CustomUser',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='deleted_documents'
    )
    
    # Version tracking (for array-like storage of multiple versions)
    version = models.IntegerField(default=1, help_text="Version number of this document")
    custom_sequence = models.IntegerField(default=0, help_text="Manual override for filing pack document ordering")
    annexure = models.CharField(max_length=100, blank=True, default='', help_text="Court annexure label, e.g. '1', '2 series', '3', or blank")
    document_date = models.DateField(null=True, blank=True, help_text="Date of court order, filing, or document")
    bookmark_group = models.CharField(max_length=150, blank=True, default='', help_text="Custom sub-bookmark or date folder label in master filing pack")
    parent_document = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='versions',
        help_text="Original document if this is a new version"
    )
    
    # Timestamps
    uploaded_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['custom_sequence', '-uploaded_at']
        indexes = [
            models.Index(fields=['firm', 'is_deleted']),
            models.Index(fields=['client', 'is_deleted']),
            models.Index(fields=['case', 'is_deleted']),
            models.Index(fields=['uploaded_by', 'is_deleted']),
        ]
    
    def get_document_type_display(self):
        if self.document_type == 'personalized_document':
            return 'Personalized Document'
        if (
            self.document_category == 'personalized_template' or
            (self.description and (
                'personalized template' in self.description.lower() or
                'imported from word' in self.description.lower()
            ))
        ):
            if self.document_type in ['other', 'custom', '', None]:
                return 'Personalized Document'
        
        field = self._meta.get_field('document_type')
        val = getattr(self, field.attname, self.document_type)
        return dict(field.flatchoices).get(val, str(val) if val else 'Other Document')

    def __str__(self):
        return f"{self.document_title} - {self.get_document_type_display()}"
    
    def soft_delete(self, user):
        """Soft delete the document"""
        self.is_deleted = True
        self.deleted_at = timezone.now()
        self.deleted_by = user
        self.save()
    
    def restore(self):
        """Restore a soft-deleted document"""
        self.is_deleted = False
        self.deleted_at = None
        self.deleted_by = None
        self.save()


# Import PDF-style court form templates and version models
from .models_templates import CourtFormTemplate, FilledCourtForm, CaseSignature
from .models_versions import CaseDraftVersion
from .models_annotation_shares import PdfAnnotationRecipient, PdfAnnotationShare, PdfReviewComment, PdfSharedVersion

__all__ = ['UserDocument', 'CourtFormTemplate', 'FilledCourtForm', 'CaseDraftVersion', 'CaseSignature',
           'PdfAnnotationRecipient', 'PdfAnnotationShare', 'PdfReviewComment']
