from rest_framework import serializers

from .models_annotation_shares import PdfAnnotationRecipient, PdfReviewComment


class PointSerializer(serializers.Serializer):
    """Coordinates on the unrotated PDF page, as a fraction of page size."""

    x = serializers.FloatField(min_value=0, max_value=1)
    y = serializers.FloatField(min_value=0, max_value=1)


class RectangleSerializer(PointSerializer):
    width = serializers.FloatField(min_value=0, max_value=1)
    height = serializers.FloatField(min_value=0, max_value=1)

    def validate(self, attrs):
        if attrs["x"] + attrs["width"] > 1.000001 or attrs["y"] + attrs["height"] > 1.000001:
            raise serializers.ValidationError("The annotation must fit on the PDF page.")
        return attrs


class AnnotationSerializer(serializers.Serializer):
    # IDs embed document anchors and text quotes and are stored intact in JSON.
    id = serializers.CharField(trim_whitespace=False)
    kind = serializers.ChoiceField(choices=("highlight", "note", "drawing"))
    page = serializers.IntegerField(min_value=1, max_value=100000)
    text = serializers.CharField(max_length=12000, allow_blank=True, default="")
    color = serializers.RegexField(r"^#[0-9a-fA-F]{6}$", default="#facc15")
    rects = RectangleSerializer(many=True, max_length=500, default=list)
    points = PointSerializer(many=True, max_length=12000, default=list)
    opacity = serializers.FloatField(min_value=0.05, max_value=1, default=0.75)
    stroke_width = serializers.FloatField(min_value=0.1, max_value=50, default=2)

    def validate(self, attrs):
        if attrs["kind"] == "drawing":
            if len(attrs["points"]) < 2 or attrs["rects"]:
                raise serializers.ValidationError("A drawing requires a path on the PDF page.")
        elif not attrs["rects"] or attrs["points"]:
            raise serializers.ValidationError("Choose an area on the PDF page for this annotation.")
        if attrs["kind"] == "note" and not attrs["text"].strip():
            raise serializers.ValidationError("Enter a note.")
        return attrs


class RecipientSerializer(serializers.Serializer):
    user_id = serializers.UUIDField()
    access = serializers.ChoiceField(choices=PdfAnnotationRecipient.Access.choices)


class DocumentSelectionSerializer(serializers.Serializer):
    case_id = serializers.UUIDField()
    document_identifier = serializers.CharField(max_length=255)


def validate_annotations(annotations):
    if len({annotation["id"] for annotation in annotations}) != len(annotations):
        raise serializers.ValidationError("Annotation IDs must be unique.")
    return annotations


class CreateShareSerializer(DocumentSelectionSerializer):
    source_digest = serializers.RegexField(r"^[0-9a-f]{64}$")
    annotations = AnnotationSerializer(many=True, default=list)
    workspace_snapshot = serializers.DictField(required=False, default=dict)
    recipients = RecipientSerializer(many=True, allow_empty=False, max_length=500)

    def validate_annotations(self, annotations):
        return validate_annotations(annotations)


class UpdateAnnotationsSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    annotations = AnnotationSerializer(many=True)

    def validate_annotations(self, annotations):
        return validate_annotations(annotations)


class UpdateWorkspaceSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    workspace_snapshot = serializers.DictField()
    annotations = AnnotationSerializer(many=True, required=False)

    def validate_annotations(self, annotations):
        return validate_annotations(annotations)


class UpdateRecipientsSerializer(serializers.Serializer):
    revision = serializers.IntegerField(min_value=1)
    recipients = RecipientSerializer(many=True, max_length=500)


class ReviewCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    can_remove = serializers.SerializerMethodField()
    page = serializers.IntegerField(min_value=1, max_value=100000)
    text = serializers.CharField(max_length=12000)

    class Meta:
        model = PdfReviewComment
        fields = ("id", "author_name", "page", "text", "workspace_node_id", "workspace_label", "created_at", "can_remove")
        read_only_fields = ("id", "workspace_label", "created_at")

    def validate(self, attrs):
        node_id = attrs.get("workspace_node_id")
        if not node_id:
            return attrs
        nodes = (self.context["share"].workspace_snapshot or {}).get("nodes")
        if not isinstance(nodes, list):
            nodes = []
        node = next((node for node in nodes if isinstance(node, dict) and node.get("id") == node_id), None)
        if node is None:
            raise serializers.ValidationError({"workspace_node_id": "This workspace item is unavailable. Refresh the draft and try again."})
        attrs["workspace_label"] = next(
            (" ".join(label.split())[:160] for label in (node.get("text"), node.get("title")) if isinstance(label, str) and label.strip()),
            "Workspace annotation",
        )
        return attrs

    def get_author_name(self, comment):
        return (comment.author.get_full_name() or comment.author.username) if comment.author else "Former member"

    def get_can_remove(self, comment):
        return self.context.get("can_comment", False) and comment.author_id == self.context["request"].user.pk
