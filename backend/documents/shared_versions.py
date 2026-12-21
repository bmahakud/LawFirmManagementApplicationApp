"""Server-side shared-document history. Call mutations while holding the share lock."""
from copy import deepcopy

from rest_framework.exceptions import PermissionDenied
from .models_annotation_shares import PdfSharedVersion

CONTENT_COLLECTIONS = ('nodes', 'anchors', 'excerpts', 'bookmarks', 'canvasEdges', 'workspaceLinks',
                       'workspaceBoards', 'textHighlights', 'freeformHighlights', 'sourceTextboxes',
                       'inkStrokes', 'sourceBookmarks', 'pageEdits', 'globalTags')


def changes_between(before, after, old_annotations=(), annotations=()):
    changes = []
    for collection in (*CONTENT_COLLECTIONS, 'annotations'):
        a = old_annotations if collection == 'annotations' else before.get(collection, [])
        b = annotations if collection == 'annotations' else after.get(collection, [])
        a = {str(item['id']): item for item in a if isinstance(item, dict) and item.get('id')} if isinstance(a, (list, tuple)) else {}
        b = {str(item['id']): item for item in b if isinstance(item, dict) and item.get('id')} if isinstance(b, (list, tuple)) else {}
        for item_id in sorted(set(a) | set(b)):
            if a.get(item_id) != b.get(item_id):
                old, new = a.get(item_id), b.get(item_id)
                changes.append({'collection': collection, 'id': item_id,
                                'action': 'added' if old is None else 'deleted' if new is None else 'changed',
                                'before': old, 'after': new})
    for key in ('activeWorkspaceBoardId', 'workspaceArrangement', 'workspaceBackground', 'workspaceBackgroundColor', 'viewerLayout'):
        if before.get(key) != after.get(key):
            changes.append({'collection': 'settings', 'id': key, 'action': 'changed',
                            'before': {'value': before.get(key)}, 'after': {'value': after.get(key)}})
    return changes


def baseline(share):
    if not share.versions.exists():
        # Older overwritten states and their editors are unknown. Never invent them.
        PdfSharedVersion.objects.create(share=share, revision=share.revision,
            author_name='Unknown editor (before history tracking)', kind='baseline',
            created_at=share.updated_at, version_name='History tracking started',
            snapshot_data=share.workspace_snapshot, annotations=share.annotations, source_file_name=share.file_name)


def record(share, actor, kind='edit', restored_from=None, operation_id=None):
    previous = share.versions.order_by('-revision').first()
    return PdfSharedVersion.objects.create(share=share, revision=share.revision, created_by=actor,
        author_name=(actor.get_full_name() or actor.username)[:255], author_role=actor.user_type,
        kind=kind, snapshot_data=deepcopy(share.workspace_snapshot), annotations=deepcopy(share.annotations),
        source_file_name=share.file_name, restored_from=restored_from, operation_id=operation_id,
        changes=changes_between(previous.snapshot_data if previous else {}, share.workspace_snapshot,
                                previous.annotations if previous else (), share.annotations))


def history_access(view, share):
    if view._access(share) not in ('manage', 'edit'):
        raise PermissionDenied('Edit access is required to view or restore version history.')


def version_data(version, detail=False):
    result = {'id': str(version.pk), 'revision': version.revision, 'version_name': version.version_name,
              'author_id': str(version.created_by_id) if version.created_by_id else None,
              'author_name': version.author_name, 'author_role': version.author_role,
              'created_at': version.created_at, 'is_named': version.is_named, 'kind': version.kind,
              'restored_from': str(version.restored_from_id) if version.restored_from_id else None,
              'restored_from_revision': version.restored_from.revision if version.restored_from_id else None,
              'change_count': len(version.changes)}
    if detail:
        result.update(snapshot_data=version.snapshot_data, annotations=version.annotations, changes=version.changes)
    return result
